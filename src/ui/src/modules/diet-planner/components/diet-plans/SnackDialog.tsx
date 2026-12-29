import { useMealSchedule } from '@modules/diet-planner/api/hooks/useMealSchedule';
import {
  type MealEntryDto,
  type UnavailableItem,
  useRecordSnack,
  useUpdateSnack,
} from '@modules/diet-planner/api/hooks/useMeals';
import { loadFailed, saveErrorKey } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { Button } from '@shared/components/ui/Button';
import { DatePicker } from '@shared/components/ui/DatePicker';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui/Dialog';
import { Input } from '@shared/components/ui/Input';
import { Label } from '@shared/components/ui/Label';
import { Select } from '@shared/components/ui/Select';
import { useToast } from '@shared/context/ToastContext';
import { useRequestId } from '@shared/hooks/useRequestId';
import { useSingleFlight } from '@shared/hooks/useSingleFlight';
import { useId, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { EatenProductRows } from './EatenProductRows';
import { newRow, readRows, recordedRows } from './productRows';

export interface SnackDialogProps {
  /** The snack to change; absent = a new one. */
  snack?: MealEntryDto | undefined;
  /** Who ate it, which also picks the meal slots; absent = the caller. */
  personId?: string | undefined;
  /** Day of a new snack, `YYYY-MM-DD`. */
  initialDate?: string | undefined;
  initialSlotId?: string | undefined;
  /** Gets the focus when a change took the snack away from where its menu was opened. */
  fallbackFocus?: RefObject<HTMLElement | null> | undefined;
  onClose: () => void;
}

/** Records products eaten without a planned meal. Rendered only while it is open. */
export function SnackDialog({
  snack,
  personId,
  initialDate = '',
  initialSlotId = '',
  fallbackFocus,
  onClose,
}: SnackDialogProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const id = useId();
  const singleFlight = useSingleFlight();
  const requestId = useRequestId();
  const record = useRecordSnack();
  const update = useUpdateSnack();
  const isSaving = record.isPending || update.isPending;
  const scheduleQuery = useMealSchedule(personId);
  const slots = scheduleQuery.data?.slots ?? [];

  const [initial] = useState(() => ({
    date: snack?.date.slice(0, 10) ?? initialDate,
    slotId: snack?.mealSlotId ?? initialSlotId,
    time: snack?.mealTime?.slice(0, 5) ?? '',
    notes: snack?.notes ?? '',
    rows: snack ? recordedRows(snack) : [newRow()],
  }));
  const [form, setForm] = useState(initial);

  const { products, isIncomplete, tooLargeText, unavailableName } = readRows(form.rows, t);
  const problem = isIncomplete
    ? t('snack_form.incomplete')
    : (tooLargeText ??
      (products.length === 0
        ? t('snack_form.empty')
        : form.slotId === ''
          ? t('snack_form.no_slot')
          : null));

  const save = async () => {
    const data = {
      date: form.date,
      mealSlotId: form.slotId,
      products,
      notes: form.notes.trim() || null,
      mealTime: form.time || null,
    };
    try {
      if (snack) await update.mutateAsync({ id: snack.id, data });
      else {
        const request = { ...data, personId: personId ?? null };
        await record.mutateAsync({
          ...request,
          clientRequestId: requestId.idFor(JSON.stringify(request)),
        });
      }
      toast.success(t(snack ? 'snack_form.edit_success' : 'snack_form.add_success'));
      onClose();
    } catch (error) {
      const { unavailable } = error as { unavailable?: UnavailableItem };
      const name = unavailable && unavailableName(unavailable);
      toast.error(
        unavailable
          ? name
            ? t('override_dialog.unavailable.named', { name })
            : t('override_dialog.unavailable.product')
          : t(saveErrorKey(error, snack ? 'snack_form.edit_error' : 'snack_form.add_error')),
      );
    }
  };

  return (
    <Dialog
      open
      unsaved={JSON.stringify(form) !== JSON.stringify(initial) && !isSaving}
      onOpenChange={(open) => {
        // Closed while saving, it could be opened again and then closed by this save.
        if (!open && !isSaving) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90vh] max-w-lg overflow-y-auto"
        {...(fallbackFocus ? { fallbackFocus } : {})}
      >
        <DialogHeader>
          <DialogTitle>{t(snack ? 'snack_form.edit_title' : 'snack_form.add_title')}</DialogTitle>
          <DialogDescription>{t('snack_form.description')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (problem === null) void singleFlight(save);
          }}
        >
          {loadFailed(scheduleQuery) ? (
            <LoadError queries={[scheduleQuery]} title={t('meal_schedule.title')} />
          ) : scheduleQuery.isPending ? (
            <p role="status" className="text-muted-foreground text-sm">
              {t('common.loading')}
            </p>
          ) : slots.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t('snack_form.schedule_required')}{' '}
              <Link
                className="text-primary underline"
                to="/diet-planner/profile?section=meal-schedule"
              >
                {t('meal_form.configure_schedule')}
              </Link>
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label id={`${id}-date`}>{t('meal_form.date_label')}</Label>
              <DatePicker
                labelledBy={`${id}-date`}
                value={form.date}
                // It is already eaten.
                maxDate={new Date()}
                onChange={(date) => {
                  // Pressing the chosen day again clears it; a snack always has a day.
                  if (date !== null) setForm((f) => ({ ...f, date }));
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-slot`}>{t('meal_form.meal_type_label')}</Label>
              <Select
                id={`${id}-slot`}
                value={form.slotId}
                onChange={(e) => {
                  setForm((f) => ({ ...f, slotId: e.target.value }));
                }}
              >
                {form.slotId === '' && <option value="">—</option>}
                {slots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slot.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <EatenProductRows
            heading={t('snack_form.products')}
            rows={form.rows}
            isSaving={isSaving}
            onChange={(change) => {
              setForm((f) => ({ ...f, rows: change(f.rows) }));
            }}
          />
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-time`}>{t('meal_form.time_label')}</Label>
            <div className="flex gap-2">
              <Input
                id={`${id}-time`}
                type="time"
                aria-describedby={`${id}-time-hint`}
                value={form.time}
                onChange={(e) => {
                  setForm((f) => ({ ...f, time: e.target.value }));
                }}
              />
              {form.time && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setForm((f) => ({ ...f, time: '' }));
                  }}
                >
                  {t('meal_form.clear_time')}
                </Button>
              )}
            </div>
            <p id={`${id}-time-hint`} className="text-muted-foreground text-xs">
              {t('meal_form.time_hint')}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-notes`}>{t('meal_form.notes_label')}</Label>
            <Input
              id={`${id}-notes`}
              placeholder={t('meal_form.notes_placeholder')}
              value={form.notes}
              onChange={(e) => {
                setForm((f) => ({ ...f, notes: e.target.value }));
              }}
            />
          </div>
          {/* Always there: a live region that appears together with its text may not be read out. */}
          <p role="status" className="text-muted-foreground text-xs">
            {problem}
          </p>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={isSaving}>
                {t('common.cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={problem !== null || isSaving}>
              {isSaving ? t('common.saving') : t(snack ? 'snack_form.save' : 'snack_form.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
