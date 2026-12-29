import * as PopoverPrimitive from '@radix-ui/react-popover';
import { cn } from '@shared/lib/utils';

import { Calendar } from './Calendar';

import type { Matcher } from 'react-day-picker';

const DEFAULT_START_YEAR = new Date().getFullYear() - 100;
const DEFAULT_END_YEAR = new Date().getFullYear() + 10;

export interface DatePopoverContentProps {
  selected: Date | undefined;
  /** Gets `undefined` when the chosen day is pressed again. */
  onSelect: (date: Date | undefined) => void;
  /** Disable days before this date. */
  minDate?: Date | undefined;
  /** Disable days after this date. */
  maxDate?: Date | undefined;
  disabled?: boolean | undefined;
}

/** The calendar that opens from a date field, inside its popover root. */
export function DatePopoverContent({
  selected,
  onSelect,
  minDate,
  maxDate,
  disabled,
}: DatePopoverContentProps) {
  const disabledMatchers: Matcher[] = [
    ...(minDate ? [{ before: minDate }] : []),
    ...(maxDate ? [{ after: maxDate }] : []),
  ];

  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align="start"
        sideOffset={4}
        className={cn(
          'bg-popover text-popover-foreground border-border z-50 rounded-md border shadow-md',
          'data-[state=open]:animate-in data-[state=closed]:animate-out',
          'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
          'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
          'data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2',
        )}
      >
        <Calendar
          mode="single"
          captionLayout="dropdown"
          hideNavigation
          startMonth={new Date(DEFAULT_START_YEAR, 0)}
          endMonth={new Date(DEFAULT_END_YEAR, 11)}
          // Without it the calendar opens on this month, wherever the chosen day is.
          {...(selected ? { defaultMonth: selected } : {})}
          selected={selected}
          onSelect={onSelect}
          disabled={disabledMatchers.length > 0 ? disabledMatchers : disabled}
          classNames={{
            month_caption: 'flex items-center justify-center gap-1 py-1',
            caption_label: 'hidden',
          }}
        />
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}
