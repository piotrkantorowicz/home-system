import { usePreferences } from '@shared/hooks/usePreferences';
import { cn } from '@shared/lib/utils';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DayPicker, type DayPickerProps } from 'react-day-picker';
import { enGB } from 'react-day-picker/locale/en-GB';
import { pl } from 'react-day-picker/locale/pl';
import { useTranslation } from 'react-i18next';

export type CalendarProps = DayPickerProps;

/** Month and day names in the app language; the week starts on the day set in Preferences. */
export function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: CalendarProps) {
  const { i18n } = useTranslation();
  const { prefs } = usePreferences();

  return (
    <DayPicker
      locale={i18n.language.startsWith('pl') ? pl : enGB}
      weekStartsOn={prefs.weekStart === 'sunday' ? 0 : 1}
      showOutsideDays={showOutsideDays}
      className={cn('p-3', className)}
      classNames={{
        months: 'relative flex flex-col sm:flex-row gap-4',
        month: 'flex flex-col gap-4',
        month_caption: 'flex items-center justify-between gap-2 px-1 pt-1 h-9 max-md:h-12',
        caption_label: 'text-sm font-medium',
        nav: 'absolute top-1 right-1 flex items-center gap-1',
        button_previous:
          'inline-flex h-7 w-7 max-md:size-11 items-center justify-center rounded-md border p-0 opacity-50 shadow-sm transition-colors hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        button_next:
          'inline-flex h-7 w-7 max-md:size-11 items-center justify-center rounded-md border p-0 opacity-50 shadow-sm transition-colors hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        dropdowns: 'flex flex-1 items-center justify-center gap-1',
        dropdown:
          'relative inline-flex items-center rounded-md border border-input px-2 py-1 max-md:py-0 text-sm font-medium focus-within:ring-2 focus-within:ring-ring',
        months_dropdown: 'h-7 max-md:h-11 appearance-none bg-transparent pr-4 focus:outline-none',
        years_dropdown: 'h-7 max-md:h-11 appearance-none bg-transparent pr-4 focus:outline-none',
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        weekday:
          'text-muted-foreground w-9 max-md:w-day rounded-md text-center text-[0.8rem] font-normal',
        week: 'mt-2 max-md:mt-0 flex w-full',
        day: 'relative p-0 text-center text-sm',
        day_button:
          'h-9 w-9 max-md:h-11 max-md:w-day rounded-md p-0 font-normal transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-selected:opacity-100',
        selected:
          '[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary [&>button]:hover:text-primary-foreground',
        today: '[&>button]:bg-accent [&>button]:text-accent-foreground',
        outside: '[&>button]:text-muted-foreground [&>button]:opacity-50',
        disabled:
          '[&>button]:text-muted-foreground [&>button]:opacity-50 [&>button]:cursor-not-allowed',
        range_middle:
          '[&>button]:rounded-none [&>button]:bg-accent [&>button]:text-accent-foreground',
        range_start: '[&>button]:rounded-l-md',
        range_end: '[&>button]:rounded-r-md',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === 'left' ? (
            <ChevronLeft className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          ),
      }}
      {...props}
    />
  );
}
