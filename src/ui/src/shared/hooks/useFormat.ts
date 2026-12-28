import { usePreferences } from '@shared/hooks/usePreferences';
import * as format from '@shared/lib/format';
import { useTranslation } from 'react-i18next';

/** The format helpers bound to the active language and the user's unit/grouping preferences. */
export function useFormat() {
  const { i18n } = useTranslation();
  const { prefs } = usePreferences();
  const lang = i18n.language;
  const fp: format.FormatPrefs = {
    lang,
    thinSpaceThousands: prefs.thinSpaceThousands,
    energyUnit: prefs.energyUnit,
    weightUnit: prefs.weightUnit,
    volumeUnit: prefs.volumeUnit,
  };

  return {
    number: (value: number | null | undefined, decimals?: { min?: number; max?: number }) =>
      format.formatNumber(value, fp, decimals),
    compact: (value: number | null | undefined) => format.formatCompact(value, fp),
    signed: format.formatSigned,
    energyParts: (kcal: number | null | undefined) => format.energyParts(kcal, fp),
    energy: (kcal: number | null | undefined) => format.formatEnergy(kcal, fp),
    grams: (g: number | null | undefined) => format.formatGrams(g, fp),
    weight: (kg: number | null | undefined) => format.formatWeight(kg, fp),
    waterParts: (ml: number) => format.waterParts(ml, fp),
    volume: (ml: number | null | undefined) => format.formatVolume(ml, fp),
    litres: (ml: number | null | undefined) => format.formatLitres(ml, fp),
    waterProgress: (
      ml: number | null | undefined,
      goalMl: number | null | undefined,
      ofWord?: string,
    ) => format.formatWaterProgress(ml, goalMl, fp, ofWord),
    money: (amount: string | number | null | undefined, opts?: { currency?: string }) =>
      format.formatMoney(amount, fp, opts),
    amountInput: (amount: string) => format.amountInput(amount, lang),
    quantity: (amount: number | null | undefined, unit: format.ProductUnit, decimals?: number) =>
      format.formatQuantity(amount, unit, fp, decimals),
    quantityParts: (amount: number, unit: format.ProductUnit) =>
      format.quantityParts(amount, unit, fp),
    exactQuantity: (amount: number, unit: format.ProductUnit) =>
      format.formatExactQuantity(amount, unit, fp),
    unit: (unit: format.ProductUnit, count?: number) => format.unitLabel(unit, count, lang),
    date: (day: format.DateInput) => format.formatDate(day, lang),
    dayMonth: (day: format.DateInput) => format.formatDayMonth(day, lang),
    dayShort: (day: format.DateInput) => format.formatDayShort(day, lang),
    dayLong: (day: format.DateInput, opts?: { weekday?: boolean; year?: boolean }) =>
      format.formatDayLong(day, lang, opts),
    weekday: (day: format.DateInput) => format.formatWeekday(day, lang),
    month: (month: format.DateInput) => format.formatMonth(month, lang),
    monthName: (month: format.DateInput, style?: 'long' | 'short') =>
      format.formatMonthName(month, lang, style),
    monthYearShort: (month: format.DateInput) => format.formatMonthYearShort(month, lang),
    dayRange: (from: format.DateInput, to: format.DateInput) =>
      format.formatDayRange(from, to, lang),
    time: (iso: format.DateInput) => format.formatTime(iso, lang),
    dateTime: (iso: format.DateInput) => format.formatDateTime(iso, lang),
  } as const;
}
