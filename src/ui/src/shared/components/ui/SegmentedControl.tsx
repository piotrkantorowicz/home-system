import * as RovingFocus from '@radix-ui/react-roving-focus';
import { cn } from '@shared/lib/utils';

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
  const tabs = tabsId !== undefined;

  // Roving focus itself, not Radix's RadioGroup: that one selects only while the arrow key is
  // still down when focus arrives, so a quick tap would move focus and leave the selection behind.
  return (
    <RovingFocus.Root
      role={tabs ? 'tablist' : 'radiogroup'}
      aria-label={label}
      loop
      {...(tabs ? { orientation: 'horizontal' } : {})}
      // Follows the value, so that tabbing in always lands on the selected option.
      currentTabStopId={value}
      className={cn('border-border bg-card flex gap-0.5 rounded-md border p-1', className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        const select = () => {
          if (!active) onChange(option.value);
        };
        return (
          <RovingFocus.Item key={option.value} tabStopId={option.value} active={active} asChild>
            <button
              type="button"
              {...(tabs
                ? {
                    role: 'tab',
                    id: tabId(tabsId, option.value),
                    'aria-selected': active,
                    'aria-controls': active ? tabPanelId(tabsId, option.value) : undefined,
                  }
                : { role: 'radio', 'aria-checked': active })}
              onMouseDown={(event) => {
                // Focus selects, and opening the context menu must not.
                if (event.button !== 0 || event.ctrlKey) event.preventDefault();
              }}
              onFocus={select}
              onClick={select}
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
          </RovingFocus.Item>
        );
      })}
    </RovingFocus.Root>
  );
}
