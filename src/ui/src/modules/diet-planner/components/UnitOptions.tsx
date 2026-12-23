import { UNITS } from '@modules/diet-planner/units';
import { useTranslation } from 'react-i18next';

/** `<option>`s for a unit `<select>`; a stored unit outside the list stays selectable as is. */
export function UnitOptions({ current }: { current?: string | undefined }) {
  const { t } = useTranslation();
  return (
    <>
      {current && !(UNITS as readonly string[]).includes(current) ? (
        <option value={current}>{current}</option>
      ) : null}
      {UNITS.map((unit) => (
        <option key={unit} value={unit}>
          {t(`product_form.units.${unit}`)}
        </option>
      ))}
    </>
  );
}
