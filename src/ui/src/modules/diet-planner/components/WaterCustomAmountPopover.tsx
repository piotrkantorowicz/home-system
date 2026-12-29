import { INPUT_LIMITS } from '@modules/diet-planner/limits';
import { waterField } from '@modules/diet-planner/utils/waterAmount';
import { Button, Input, Popover, PopoverContent, PopoverTrigger } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { usePreferences } from '@shared/hooks/usePreferences';
import { cn } from '@shared/lib/utils';
import { Minus, Plus, Waves } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface WaterCustomAmountPopoverProps {
  /** Up to three amounts to offer as one-tap presets (e.g. the day's own most-used sizes). */
  presets: number[];
  onAdd: (amountMl: number, note?: string) => void;
  pending?: boolean;
  triggerSize?: 'xl' | 'sm';
  /** Replaces the "Other…" button. */
  trigger?: React.ReactElement;
  /** Fits the button to the ones it stands next to. */
  triggerClassName?: string;
}

const DEFAULT_AMOUNT = 330;

/**
 * "Custom amount" as a popover instead of two permanently-expanded inputs
 * plus a button (BUILD_REVIEW.md #fix-water). A number field in the chosen unit with
 * a stepper, up to three presets, and an optional note.
 */
export function WaterCustomAmountPopover({
  presets,
  onAdd,
  pending = false,
  triggerSize = 'xl',
  trigger,
  triggerClassName,
}: WaterCustomAmountPopoverProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { prefs } = usePreferences();
  const fmt = useFormat();
  const id = useId();
  const unit = prefs.volumeUnit;
  const field = waterField(unit);
  // The text as typed, and the amount it stands for: a preset must not change by being shown in ounces.
  const [amount, setAmount] = useState(() => ({
    ml: DEFAULT_AMOUNT,
    text: field.toText(DEFAULT_AMOUNT),
  }));
  const [invalid, setInvalid] = useState<'range' | 'whole' | null>(null);
  const [note, setNote] = useState('');

  function choose(ml: number) {
    setInvalid(null);
    setAmount({ ml, text: field.toText(ml) });
  }

  function handleOpenChange(next: boolean) {
    // Written again: the unit may have changed since, or the text may have been left out of range.
    if (next) choose(field.isValid(amount.ml) ? amount.ml : DEFAULT_AMOUNT);
    setOpen(next);
  }

  function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    onAdd(amount.ml, note.trim() || undefined);
    setOpen(false);
    setNote('');
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        {trigger ?? (
          <Button
            type="button"
            size={triggerSize}
            variant="outline"
            className={cn('border-dashed', triggerClassName)}
            disabled={pending}
          >
            <Plus className="size-4" />
            {t('hydration.custom_trigger')}
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent
        collisionPadding={16}
        className="w-auto max-w-(--radix-popover-content-available-width)"
      >
        <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
          <label htmlFor={`${id}-amount`} className="text-12-5px font-bold">
            {t('hydration.custom_popover_title')}
          </label>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="border-input bg-card h-42px rounded-13px flex items-center overflow-hidden border max-md:h-auto">
              <button
                type="button"
                onClick={() => {
                  choose(field.step(amount.ml, -1));
                }}
                aria-label={t('hydration.custom_step_down_aria')}
                className="text-text-2 hover:bg-muted text-17px flex h-full w-9 items-center justify-center max-md:size-11"
              >
                <Minus className="size-3.5" />
              </button>
              <input
                id={`${id}-amount`}
                type="number"
                inputMode={unit === 'ml' ? 'numeric' : 'decimal'}
                required
                min={field.min}
                max={field.max}
                step={field.inputStep}
                value={amount.text}
                aria-invalid={invalid !== null}
                aria-describedby={invalid ? `${id}-unit ${id}-error` : `${id}-unit`}
                onChange={(e) => {
                  setInvalid(null);
                  setAmount({ ml: field.toMl(e.target.value), text: e.target.value });
                }}
                // The browser checks the amount on submit; its bubble is replaced by our message.
                onInvalid={(e) => {
                  e.preventDefault();
                  const { stepMismatch, rangeUnderflow, rangeOverflow } = e.currentTarget.validity;
                  setInvalid(stepMismatch && !rangeUnderflow && !rangeOverflow ? 'whole' : 'range');
                  e.currentTarget.focus();
                }}
                className="tnum text-15px focus-visible:ring-ring h-full w-20 [appearance:textfield] bg-transparent text-center font-bold focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset max-md:h-11 max-md:text-base [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <button
                type="button"
                onClick={() => {
                  choose(field.step(amount.ml, 1));
                }}
                aria-label={t('hydration.custom_step_up_aria')}
                className="text-text-2 hover:bg-muted text-17px flex h-full w-9 items-center justify-center max-md:size-11"
              >
                <Plus className="size-3.5" />
              </button>
            </div>
            <span id={`${id}-unit`} className="text-text-2 text-12px font-semibold">
              {unit}
            </span>

            {presets.length > 0 ? (
              <div className="flex gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      choose(p);
                    }}
                    className="border-border bg-card hover:border-border-strong tnum h-30px rounded-9px text-12px border px-2.5 font-bold max-md:h-11 max-md:min-w-11"
                  >
                    {fmt.number(field.inUnit(p), { max: 3 })}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {invalid ? (
            <p id={`${id}-error`} role="alert" className="text-destructive text-sm">
              {invalid === 'whole'
                ? t('hydration.custom_amount_whole')
                : t('hydration.custom_amount_range', {
                    min: fmt.number(field.min, { max: 3 }),
                    max: fmt.number(field.max, { max: 3 }),
                    unit,
                  })}
            </p>
          ) : null}

          <label htmlFor={`${id}-note`} className="text-text-2 text-label -mb-2 font-semibold">
            {t('hydration.custom_note_label')}
          </label>
          <div className="flex items-center gap-2">
            <Input
              id={`${id}-note`}
              value={note}
              maxLength={INPUT_LIMITS.waterNoteLength}
              onChange={(e) => {
                setNote(e.target.value);
              }}
              placeholder={t('hydration.custom_note_placeholder')}
              className="h-38px text-12-5px min-w-0 flex-1"
            />
            <Button type="submit" size="sm" className="gap-1.5" disabled={pending}>
              <Waves className="size-3.5" />
              {t('hydration.add_btn')}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
