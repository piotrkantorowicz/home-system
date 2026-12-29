import * as PopoverPrimitive from '@radix-ui/react-popover';
import { useFormat } from '@shared/hooks/useFormat';
import { toDate } from '@shared/lib/format';
import { parseTypedDate } from '@shared/lib/typedDate';
import { cn } from '@shared/lib/utils';
import { format } from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { DatePopoverContent } from './DatePopoverContent';
import { Input, type InputProps } from './Input';
import { useFieldLabel } from './fieldMessage';

export interface DateInputProps extends Omit<
  InputProps,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max'
> {
  /** ISO date (YYYY-MM-DD), or empty. */
  value: string;
  /**
   * Gets the ISO date, or an empty string while the text is not a whole date. Called when that
   * differs from `value`; `onInput` hears every change of the text.
   */
  onChange: (value: string) => void;
  /** First and last ISO date the calendar offers. A typed date is for the form to check. */
  min?: string;
  max?: string;
  /** What the calendar button's name calls the field, where the label alone does not tell it apart. */
  calendarFor?: string;
  /** For layout, on the frame around the field and its button. */
  className?: string;
}

/**
 * A date that can be typed or picked, written in the app language. The browser's own date field
 * follows the browser's language instead.
 */
export function DateInput({
  value,
  onChange,
  min,
  max,
  className,
  onBlur,
  disabled,
  calendarFor,
  ...props
}: DateInputProps) {
  const { t, i18n } = useTranslation();
  const { date: formatDate } = useFormat();
  const label = useFieldLabel(props.id);
  const calendarField = calendarFor ?? label;
  const [open, setOpen] = useState(false);
  // The text as typed, and the value it gave. It counts only until the form has another value.
  const [draft, setDraft] = useState<{ text: string; value: string } | null>(null);
  const selected = toDate(value) ?? undefined;
  const written = selected ? formatDate(selected) : '';

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Anchor asChild>
        <div className={cn('relative', className)}>
          <Input
            autoComplete="off"
            placeholder={t('common.date_example')}
            {...props}
            disabled={disabled}
            type="text"
            className="tnum pr-11"
            value={draft?.value === value ? draft.text : written}
            onChange={(event) => {
              const text = event.target.value;
              const next = parseTypedDate(text, i18n.language) ?? '';
              setDraft({ text, value: next });
              if (next !== value) onChange(next);
            }}
            onBlur={(event) => {
              // A date is written out, so that a mixed-up day and month show. Other text stays to be corrected.
              if (draft?.value) setDraft(null);
              onBlur?.(event);
            }}
          />
          <PopoverPrimitive.Trigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-label={
                calendarField
                  ? t('common.open_calendar_for', { field: calendarField })
                  : t('common.open_calendar')
              }
              className="focus-visible:ring-ring absolute inset-y-0 right-0 grid w-10 place-items-center rounded-md focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 max-md:w-11"
            >
              <CalendarIcon className="text-muted-foreground size-4" />
            </button>
          </PopoverPrimitive.Trigger>
        </div>
      </PopoverPrimitive.Anchor>
      <DatePopoverContent
        selected={selected}
        minDate={toDate(min) ?? undefined}
        maxDate={toDate(max) ?? undefined}
        onSelect={(day) => {
          // Pressing the chosen day again keeps it.
          if (day) {
            setDraft(null);
            onChange(format(day, 'yyyy-MM-dd'));
          }
          setOpen(false);
        }}
      />
    </PopoverPrimitive.Root>
  );
}
