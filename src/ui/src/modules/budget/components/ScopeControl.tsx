import { SegmentedControl, Select } from '@shared/components/ui';
import { useTranslation } from 'react-i18next';

import type { SpendingScope } from '../hooks/useSpendingScope';

export interface ScopeControlProps {
  spending: SpendingScope;
  onChange: (values: { scope: string | null; owner: string | null }) => void;
}

/** The shared/mine choice and, for adults with managed members, whose spending. Adults only. */
export function ScopeControl({ spending, onChange }: ScopeControlProps) {
  const { t } = useTranslation('budget');
  const { adult, scope, owner, managed } = spending;
  if (!adult) return null;
  // The same choice also shows a managed member's spending, which is not "mine".
  const member = managed.find((m) => m.personId === owner);
  return (
    <>
      <SegmentedControl
        label={t('scope')}
        value={scope}
        onChange={(value) => {
          onChange({ scope: value === 'shared' ? null : value, owner: null });
        }}
        options={[
          { value: 'shared', label: t('scope_shared') },
          {
            value: 'personal',
            label: member ? t('scope_of', { name: member.displayName }) : t('scope_mine'),
          },
        ]}
      />
      {scope === 'personal' && managed.length > 0 && (
        <label className="text-sm">
          <span className="text-text-2 mr-2 text-xs font-semibold">{t('whose_spending')}</span>
          <Select
            className="inline-block w-auto"
            value={owner ?? ''}
            onChange={(event) => {
              onChange({ scope, owner: event.target.value || null });
            }}
          >
            <option value="">{t('you')}</option>
            {managed.map((m) => (
              <option key={m.personId} value={m.personId}>
                {m.displayName}
              </option>
            ))}
          </Select>
        </label>
      )}
    </>
  );
}
