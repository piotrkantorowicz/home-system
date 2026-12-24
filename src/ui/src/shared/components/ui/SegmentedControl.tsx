import { cn } from '@shared/lib/utils';
import { useId } from 'react';

import { tabId, tabPanelId } from './tabIds';

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedControlOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
  /**
   * Renders tabs instead of radios, for switching between panels. The caller spreads
   * `tabPanelProps(tabsId, value)` on the panel.
   */
  tabsId?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
  tabsId,
}: SegmentedControlProps<T>) {
  const groupName = useId();
  const tabs = tabsId !== undefined;

  const move = (dir: -1 | 1) => {
    const index = options.findIndex((o) => o.value === value);
    const next = options[(index + dir + options.length) % options.length];
    if (next) onChange(next.value);
  };

  const handleTabKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    // Alt or Cmd with an arrow is the browser's back and forward.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const index = options.findIndex((o) => o.value === value);
    const target = {
      ArrowRight: (index + 1) % options.length,
      ArrowLeft: (index - 1 + options.length) % options.length,
      Home: 0,
      End: options.length - 1,
    }[event.key];
    const next = target === undefined ? undefined : options[target];
    if (!next) return;
    event.preventDefault();
    onChange(next.value);
    event.currentTarget.parentElement
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [options.indexOf(next)]?.focus();
  };

  return (
    <div
      role={tabs ? 'tablist' : 'radiogroup'}
      aria-label={label}
      className={cn('border-border bg-card flex gap-0.5 rounded-md border p-1', className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            {...(tabs
              ? {
                  role: 'tab',
                  id: tabId(tabsId, option.value),
                  'aria-selected': active,
                  'aria-controls': active ? tabPanelId(tabsId, option.value) : undefined,
                }
              : { role: 'radio', name: groupName, 'aria-checked': active })}
            tabIndex={active ? 0 : -1}
            onClick={() => {
              onChange(option.value);
            }}
            onKeyDown={(event) => {
              if (tabs) {
                handleTabKey(event);
              } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                event.preventDefault();
                move(1);
              } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                event.preventDefault();
                move(-1);
              }
            }}
            className={cn(
              'text-meta focus-visible:ring-ring rounded-9px px-3.5 py-[7px] transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none',
              tabs && 'whitespace-nowrap',
              active
                ? 'bg-highlight text-highlight-ink font-semibold'
                : 'text-muted-foreground hover:text-foreground font-medium',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
