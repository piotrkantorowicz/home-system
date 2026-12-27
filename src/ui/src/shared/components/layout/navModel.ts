import { getModules, NAV_GROUP_SETTINGS } from '@shared/lib/module-registry';
import { matchPath, parsePath } from 'react-router-dom';

/** localStorage key AppShell writes to on every navigation, and RootRedirect
 * reads from to send `/` back to the module last actually visited. */
export const LAST_MODULE_STORAGE_KEY = 'home-system-last-module';

/** The app-wide Settings page, linked from the sidebar footer and the More sheet in every module. */
export const SETTINGS_HREF = '/settings/app';

/** The last product module visited, or `null` when none is stored or storage is unavailable. */
export function readLastModule(): string | null {
  try {
    return window.localStorage.getItem(LAST_MODULE_STORAGE_KEY);
  } catch {
    return null;
  }
}

import type { AppModule, NavItem } from '@shared/lib/module-registry';
import type { TFunction } from 'i18next';
import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';

export interface RailNavItem {
  href: string;
  icon: LucideIcon;
  label: string;
  Badge?: ComponentType;
  /** Exact-match the route (index / module-root links). */
  end: boolean;
  /** See {@link NavItem.activePaths}. */
  activePaths?: readonly string[];
}

export interface NavTarget {
  href: string;
  end: boolean;
  activePaths?: readonly string[] | undefined;
}

/** Whether the page at `pathname` belongs to the menu item. The query and hash of `href` do not count. */
export function isNavItemActive(pathname: string, { href, end, activePaths = [] }: NavTarget) {
  return (
    matchPath({ path: parsePath(href).pathname ?? '/', end }, pathname) !== null ||
    activePaths.some((path) => matchPath({ path, end: false }, pathname) !== null)
  );
}

export interface NavGroup {
  /** `null` for the unlabeled first group. */
  label: string | null;
  items: RailNavItem[];
}

export interface ModuleTile {
  name: string;
  basePath: string;
  icon: LucideIcon;
  label: string;
  /** One-line summary for the module switcher; absent when the module declares none. */
  description?: string;
}

/** A sidebar footer destination backed by a `placement: 'footer'` module. */
export interface FooterDestination {
  name: string;
  /** The module's first nav item (its landing page). */
  href: string;
  icon: LucideIcon;
  label: string;
  Badge?: ComponentType;
  /** Exact-match the route, so `/household` is not active on `/household/anything`. */
  end: boolean;
}

function toRailNavItem(
  t: TFunction,
  mod: AppModule,
  { href, icon, translationKey, Badge, activePaths }: NavItem,
): RailNavItem {
  return {
    href,
    icon,
    label: t(translationKey),
    end: href === mod.basePath,
    ...(Badge ? { Badge } : {}),
    ...(activePaths ? { activePaths } : {}),
  };
}

/**
 * Whether a user holding token `roles` and household role `householdRole` may see the module
 * (see `AppModule.requiredRole` / `AppModule.householdRoles`).
 */
export function isModuleVisible(
  mod: AppModule,
  roles: readonly string[],
  householdRole: string | null = null,
): boolean {
  if (mod.requiredRole && !roles.includes(mod.requiredRole)) return false;
  return (
    !mod.householdRoles || (householdRole !== null && mod.householdRoles.includes(householdRole))
  );
}

/** Whether the household role may see a nav item (see `NavItem.householdRoles`). */
export function isNavItemVisible(
  nav: { householdRoles?: readonly string[] | undefined },
  householdRole: string | null,
): boolean {
  return (
    !nav.householdRoles || (householdRole !== null && nav.householdRoles.includes(householdRole))
  );
}

/** Whether the module is a product module listed in the module switcher (not a footer destination). */
export function isSwitcherModule(mod: AppModule): boolean {
  return mod.placement !== 'footer';
}

/** One tile per product module visible to `roles`, for the sidebar's module switcher. */
export function getModuleTiles(
  t: TFunction,
  labels: Readonly<Record<string, string>> = {},
  roles: readonly string[] = [],
  householdRole: string | null = null,
): ModuleTile[] {
  return getModules()
    .filter((mod) => isSwitcherModule(mod) && isModuleVisible(mod, roles, householdRole))
    .map((mod) => ({
      name: mod.name,
      basePath: mod.basePath,
      icon: mod.icon,
      label: labels[mod.name] ?? t(mod.translationKey),
      ...(mod.descriptionKey ? { description: t(mod.descriptionKey) } : {}),
    }));
}

/** Footer destinations (Household, Notifications, Admin…) visible to the caller, in registration order. */
export function getFooterDestinations(
  t: TFunction,
  labels: Readonly<Record<string, string>> = {},
  roles: readonly string[] = [],
  householdRole: string | null = null,
): FooterDestination[] {
  return getModules()
    .filter((mod) => !isSwitcherModule(mod) && isModuleVisible(mod, roles, householdRole))
    .map((mod) => {
      const landing = mod.navItems.find((n) => n.href === mod.basePath) ?? mod.navItems[0];
      const href = landing?.href ?? mod.basePath;
      return {
        name: mod.name,
        href,
        icon: mod.icon,
        label: labels[mod.name] ?? t(mod.translationKey),
        end: href === mod.basePath,
        ...(landing?.Badge ? { Badge: landing.Badge } : {}),
      };
    });
}

/**
 * The product module the sidebar shows nav for. A footer page (Household, Notifications…) keeps the
 * module you came from: the remembered one when still visible, else the first visible product module.
 */
export function resolveShellModule(
  pathname: string,
  roles: readonly string[],
  householdRole: string | null,
  lastModuleName: string | null,
): AppModule | undefined {
  const visible = getModules().filter(
    (mod) => isSwitcherModule(mod) && isModuleVisible(mod, roles, householdRole),
  );
  const active = getActiveModule(pathname);
  if (active && visible.includes(active)) return active;
  return visible.find((mod) => mod.name === lastModuleName) ?? visible[0];
}

/** The registered module whose `basePath` the given pathname falls under. */
export function getActiveModule(pathname: string): AppModule | undefined {
  return getModules()
    .filter((mod) => pathname === mod.basePath || pathname.startsWith(`${mod.basePath}/`))
    .sort((a, b) => b.basePath.length - a.basePath.length)[0];
}

/**
 * The module's nav items as ordered groups for the sidebar, without those marked
 * `NAV_GROUP_SETTINGS` (the shell links Settings itself, see {@link SETTINGS_HREF}).
 */
export function getSectionGroups(
  t: TFunction,
  mod: AppModule,
  householdRole: string | null = null,
): NavGroup[] {
  const groups: NavGroup[] = [];
  const groupIndex = new Map<string | null, number>();

  for (const nav of mod.navItems.filter((n) => isNavItemVisible(n, householdRole))) {
    if (nav.group === NAV_GROUP_SETTINGS) continue;

    const item = toRailNavItem(t, mod, nav);
    const key = nav.group ?? null;
    let idx = groupIndex.get(key);
    if (idx === undefined) {
      idx = groups.length;
      groupIndex.set(key, idx);
      groups.push({ label: key ? t(key) : null, items: [] });
    }
    groups[idx]?.items.push(item);
  }

  return groups;
}

export interface MobileNav {
  /** Tab items in bar order; the raised `action` sits after the first two. */
  tabs: RailNavItem[];
  action?: { href: string; icon: LucideIcon; label: string };
  /** Everything else, grouped like the sidebar, for the More sheet (settings link excluded: the footer has it). */
  moreGroups: NavGroup[];
}

/** Most phone tab slots: tabs + the raised action + the More button. */
const MAX_MOBILE_SLOTS = 5;

/**
 * The phone bottom bar for a module: its `mobileTab` items (capped so tabs, the optional raised
 * action and More fit in five slots), and the remaining destinations for the More sheet.
 */
export function getMobileNav(
  t: TFunction,
  mod: AppModule,
  householdRole: string | null = null,
): MobileNav {
  const groups = getSectionGroups(t, mod, householdRole);
  const flagged = new Map(
    mod.navItems
      .filter((n) => n.mobileTab && isNavItemVisible(n, householdRole))
      .map((n) => [n.href, n.tabTranslationKey]),
  );
  const maxTabs = MAX_MOBILE_SLOTS - 1 - (mod.mobileAction ? 1 : 0);
  const tabs = groups
    .flatMap((g) => g.items)
    .filter((i) => flagged.has(i.href))
    .slice(0, maxTabs);
  const inBar = new Set(tabs.map((i) => i.href));
  const shortened = tabs.map((item) => {
    const key = flagged.get(item.href);
    return key ? { ...item, label: t(key) } : item;
  });
  const moreGroups = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !inBar.has(i.href)) }))
    .filter((g) => g.items.length > 0);

  return {
    tabs: shortened,
    moreGroups,
    ...(mod.mobileAction
      ? {
          action: {
            href: mod.mobileAction.href,
            icon: mod.mobileAction.icon,
            label: t(mod.mobileAction.translationKey),
          },
        }
      : {}),
  };
}
