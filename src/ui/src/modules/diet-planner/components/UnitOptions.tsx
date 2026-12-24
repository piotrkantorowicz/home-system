import { UNITS } from '@modules/diet-planner/units';
import { useTranslation } from 'react-i18next';

/** `<option>`s for a unit `<select>`. */
export function UnitOptions() {
  const { t } = useTranslation();
  return UNITS.map((unit) => (
    <option key={unit} value={unit}>
      {t(`product_form.units.${unit}`)}
    </option>
  ));
}
