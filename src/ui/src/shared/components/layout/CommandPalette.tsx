import { useUserRoles } from '@shared/auth/useUserRoles';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@shared/components/ui/Dialog';
import { useHouseholdRole } from '@shared/context/HouseholdRoleContext';
import { useModuleLabels } from '@shared/context/ModuleLabelsContext';
import { useNavigationAccess } from '@shared/context/NavigationAccessContext';
import { isSubmitEnter } from '@shared/lib/keyboard';
import { getModules } from '@shared/lib/module-registry';
import { cn } from '@shared/lib/utils';
import { Search } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { isModuleVisible, isNavItemVisible } from './navModel';

import type { TFunction } from 'i18next';
import type { LucideIcon } from 'lucide-react';
import type * as React from 'react';

/** Fired by any trigger (module switcher, ⌘K) to open the palette without prop-drilling. */
export const OPEN_COMMAND_PALETTE_EVENT = 'home-system:open-command-palette';

interface Destination {
  moduleLabel: string;
  href: string;
  label: string;
  /** Parts of the page that find it as well. */
  searchTargets: readonly { label: string; href: string }[];
  Icon: LucideIcon;
}

/** A destination in the list, with the name of the part that found it. */
interface Match extends Destination {
  matchedPart?: string;
}

function collectDestinations(
  labels: Readonly<Record<string, string>>,
  t: TFunction,
  roles: readonly string[],
  householdRole: string | null,
): Destination[] {
  const out: Destination[] = [];
  for (const mod of getModules().filter((m) => isModuleVisible(m, roles, householdRole))) {
    const moduleLabel = labels[mod.name] ?? t(mod.translationKey);
    for (const nav of mod.navItems.filter((n) => isNavItemVisible(n, householdRole))) {
      out.push({
        moduleLabel,
        href: nav.href,
        label: t(nav.translationKey),
        searchTargets: (nav.searchTargets ?? [])
          .filter((s) => householdRole === null || !s.hiddenFromRoles?.includes(householdRole))
          .map((s) => ({ label: t(s.translationKey), href: s.href })),
        Icon: nav.icon,
      });
    }
  }
  return out;
}

/** The destinations that match. One found only by a part of its page leads to that part. */
function filterDestinations(destinations: Destination[], query: string): Match[] {
  const q = query.trim().toLowerCase();
  if (!q) return destinations;
  const matches = (text: string) => text.toLowerCase().includes(q);
  return destinations.flatMap((d) => {
    if (matches(d.label)) return [d];
    const target = d.searchTargets.find((s) => matches(s.label));
    if (target) return [{ ...d, href: target.href, matchedPart: target.label }];
    return matches(d.moduleLabel) ? [d] : [];
  });
}

/**
 * Cross-module "go to" palette. Flattens every registered module's nav items
 * into one filterable list — the replacement for the header search field,
 * which searched nothing. Opens on ⌘K / Ctrl+K or the custom open event.
 */
export function CommandPalette() {
  const { t } = useTranslation();
  const labels = useModuleLabels();
  const access = useNavigationAccess();
  const roles = useUserRoles();
  const householdRole = useHouseholdRole();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const listId = useId();

  useEffect(() => {
    function onOpenEvent() {
      setOpen(true);
    }
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenEvent);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenEvent);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setQuery('');
      setHighlight(0);
    }
  }

  const destinations = collectDestinations(labels, t, roles, householdRole);
  const filtered = filterDestinations(destinations, query);
  // The list can shrink under the highlight when access changes.
  const active = Math.min(highlight, filtered.length - 1);
  const optionId = (index: number) => `${listId}-${String(index)}`;

  function go(href: string) {
    if (!access.canNavigate(href)) return;
    handleOpenChange(false);
    void navigate(href);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (isSubmitEnter(event.nativeEvent)) {
      const destination = filtered[active];
      if (destination) go(destination.href);
      return;
    }
    // While an input method composes, its keys are its own.
    if (event.nativeEvent.isComposing) return;
    // The dialog leaves Escape to an open combobox. Here the list is the dialog itself.
    if (event.key === 'Escape') {
      handleOpenChange(false);
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 || filtered.length === 0) return;
    event.preventDefault();
    const next = (active + step + filtered.length) % filtered.length;
    setHighlight(next);
    // REASON: jsdom has no scrollIntoView, which the DOM types do not say.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="top-[18%] max-w-[520px] translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">{t('common.search_everything')}</DialogTitle>
        <DialogDescription className="sr-only">{t('common.search_everything')}</DialogDescription>

        {/* The ring is inset: the dialog clips everything outside it. */}
        <div className="border-border focus-within:ring-ring flex items-center gap-2.5 rounded-t-lg border-b px-4 focus-within:ring-2 focus-within:ring-inset">
          <Search className="text-muted-foreground size-15px shrink-0" strokeWidth={2} />
          <input
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={filtered.length > 0 ? optionId(active) : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlight(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={t('common.search_everything')}
            aria-label={t('common.search_everything')}
            className="text-foreground placeholder:text-muted-foreground h-52px text-14px w-full bg-transparent outline-none"
          />
        </div>

        {access.reason && (
          <p className="text-muted-foreground px-4 pt-3 text-sm">{access.reason}</p>
        )}
        {filtered.length === 0 && (
          <p role="status" className="text-muted-foreground text-13px px-3 py-6 text-center">
            {t('common.no_matches')}
          </p>
        )}
        <ul
          id={listId}
          role="listbox"
          aria-label={t('common.search_everything')}
          className="max-h-[360px] overflow-y-auto p-2"
        >
          {filtered.map((d, index) => (
            <li key={d.href} role="presentation">
              {/* Focus stays in the input, which names the highlighted option. */}
              <button
                type="button"
                role="option"
                id={optionId(index)}
                tabIndex={-1}
                disabled={!access.canNavigate(d.href)}
                aria-selected={index === active}
                data-highlighted={index === active || undefined}
                onClick={() => {
                  go(d.href);
                }}
                onMouseMove={() => {
                  setHighlight(index);
                }}
                className="aria-selected:bg-secondary text-14px flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left font-medium disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="bg-tint size-30px grid shrink-0 place-items-center rounded-sm">
                  <d.Icon className="size-4" strokeWidth={1.9} />
                </span>
                {/* A matched part comes last, so the name wraps instead of losing it. */}
                <span
                  className={cn('min-w-0 flex-1', d.matchedPart ? 'wrap-break-word' : 'truncate')}
                >
                  {d.matchedPart ? `${d.label} · ${d.matchedPart}` : d.label}
                </span>
                <span className="text-muted-foreground text-11px max-w-2/5 shrink-0 truncate font-medium">
                  {d.moduleLabel}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
