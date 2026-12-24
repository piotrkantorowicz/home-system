import { useProducts } from '@modules/diet-planner/api/hooks/useProducts';
import { Combobox } from '@shared/components/ui';
import { useTranslation } from 'react-i18next';

import { searchMessage, type PickedItem } from './pickers';

export interface ProductPickerProps {
  id: string;
  value: PickedItem;
  onChange: (value: PickedItem) => void;
}

export function ProductPicker({ id, value, onChange }: ProductPickerProps) {
  const { t } = useTranslation();
  const query = useProducts({ search: value.name, onlyMine: false, page: 1, pageSize: 20 });
  const products = query.data?.items ?? [];

  return (
    <Combobox
      id={id}
      aria-label={t('override_dialog.product')}
      listLabel={t('override_dialog.product')}
      placeholder={t('override_dialog.product')}
      value={value.name}
      onValueChange={(name) => {
        onChange({ id: '', name });
      }}
      options={products}
      selectedId={value.id}
      onSelect={({ id: productId, name }) => {
        onChange({ id: productId, name });
      }}
      message={searchMessage(t, query, products.length, 'override_dialog.no_products')}
    />
  );
}
