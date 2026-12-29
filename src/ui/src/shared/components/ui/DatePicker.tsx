import * as PopoverPrimitive from '@radix-ui/react-popover';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import { format, isValid, parseISO } from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { DatePopoverContent } from './DatePopoverContent';

export interface DatePickerProps {
  /** ISO date string (YYYY-MM-DD) or null/undefined for no selection */
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  /** Disable days before this date. */
  minDate?: Date;
  /** Disable days after this date. */
  maxDate?: Date;
  /** Applied as data-testid on the trigger button for E2E tests. */
  testId?: string;
  /** Id of the visible label. The date is read after it. */
  labelledBy: string;
  /** Id of the error text. */
  describedBy?: string | undefined;
}

function parseDate(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const d = parseISO(value);
  return isValid(d) ? d : undefined;
}

export function DatePicker({
  value,
  onChange,
  placeholder,
  className,
  disabled,
  minDate,
  maxDate,
  testId,
  labelledBy,
  describedBy,
}: DatePickerProps) {
  const { t } = useTranslation();
  const { date: formatDate } = useFormat();
  const selected = parseDate(value);
  const valueId = useId();

  function handleSelect(date: Date | undefined) {
    onChange(date ? format(date, 'yyyy-MM-dd') : null);
  }

  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          data-testid={testId}
          aria-labelledby={`${labelledBy} ${valueId}`}
          aria-describedby={describedBy}
          data-value={value ?? ''}
          className={cn(
            'bg-background border-input outline-ring flex h-10 w-full items-center justify-between rounded-md border px-3 py-2 text-sm max-md:min-h-11',
            'focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none',
            'disabled:cursor-not-allowed disabled:opacity-50',
            selected ? 'text-foreground' : 'text-muted-foreground',
            className,
          )}
        >
          <span id={valueId}>
            {selected ? formatDate(selected) : (placeholder ?? t('common.pick_a_date'))}
          </span>
          <CalendarIcon className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverPrimitive.Trigger>

      <DatePopoverContent
        selected={selected}
        onSelect={handleSelect}
        minDate={minDate}
        maxDate={maxDate}
        disabled={disabled}
      />
    </PopoverPrimitive.Root>
  );
}
