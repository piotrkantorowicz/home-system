import * as RovingFocus from '@radix-ui/react-roving-focus';
import { centerInScroller } from '@shared/lib/centerInScroller';
import { cn } from '@shared/lib/utils';
import { useEffect, useRef } from 'react';

import { tabId, tabPanelId } from './tabIds';

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedControlOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** A press on the option that is already selected, which `onChange` does not report. */
  onReselect?: (value: T) => void;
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
  onReselect,
  label,
  className,
  tabsId,
}: SegmentedControlProps<T>) {
  const tabs = tabsId !== undefined;
  // Focus selects only after a key moved it. A press focuses too, and its click selects already: with
  // both, a value that renders late (one kept in the URL) would be set twice.
  const movedByKey = useRef(false);
  const scrollerRef = useRef<HTMLDivElement>(null);

  const selectedLabel = options.find((option) => option.value === value)?.label;

  // Options that do not fit scroll sideways; the selected one must not start off-screen, nor grow
  // out of view with a longer label.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const selected = scroller?.querySelector<HTMLElement>(
      '[aria-checked="true"], [aria-selected="true"]',
    );
    if (scroller && selected) centerInScroller(scroller, selected);
  }, [value, selectedLabel]);

  // Roving focus itself, not Radix's RadioGroup: that one selects only while the arrow key is
  // still down when focus arrives, so a quick tap would move focus and leave the selection behind.
  return (
    <RovingFocus.Root
      ref={scrollerRef}
      role={tabs ? 'tablist' : 'radiogroup'}
      aria-label={label}
      loop
      {...(tabs ? { orientation: 'horizontal' } : {})}
      // Follows the value, so that tabbing in always lands on the selected option.
      currentTabStopId={value}
      // The selected option is the tab stop. As a second one, the group would be the first element of
      // a dialog, and Shift+Tab from the option would not wrap to the last.
      tabIndex={-1}
      onKeyDown={(event) => {
        // Radix has handled the key by now, and prevents the default only when it moves the focus.
        if (event.defaultPrevented) movedByKey.current = true;
      }}
      onPointerDown={() => {
        movedByKey.current = false;
      }}
      className={cn(
        'border-border bg-card flex max-w-full gap-0.5 overflow-x-auto rounded-md border p-1',
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        const select = () => {
          if (!active) onChange(option.value);
        };
        const press = () => {
          if (active) onReselect?.(option.value);
          else onChange(option.value);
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
              onFocus={() => {
                if (movedByKey.current) select();
                movedByKey.current = false;
              }}
              onClick={press}
              className={cn(
                // The tap area fills the padding of the track, which would clip anything larger.
                'touch-target relative max-md:min-h-9',
                'text-meta focus-visible:ring-ring rounded-9px shrink-0 px-3.5 py-[7px] whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none',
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
