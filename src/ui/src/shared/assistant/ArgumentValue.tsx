import { usePreferences } from '@shared/hooks/usePreferences';
import { useTranslation } from 'react-i18next';

import { argumentLabel, argumentNumber, argumentText, isCategoryCode } from './actionText';
import { nameOf } from './nameOf';

import type { Names } from './nameOf';

interface ArgumentValueProps {
  /** The argument or field that holds the value; it decides which codes are known. */
  name: string;
  value: unknown;
  names: Names;
}

/** One argument of a held write as readable text and lists, never as JSON. */
export function ArgumentValue({ name, value, names }: ArgumentValueProps) {
  const { t, i18n } = useTranslation();
  const { prefs } = usePreferences();
  const text = (sent: string) => {
    const plain = argumentText(t, i18n.language, name, sent, prefs.thinSpaceThousands);
    // A built-in category is named by a word, such as `Other`, which a note can hold as well.
    return name !== 'category' && isCategoryCode(sent) ? plain : nameOf(names, sent, plain);
  };

  // Not `none`: for several writes a null keeps what is saved or takes a default.
  if (value === null || value === undefined) return t('assistant.not_set');
  if (typeof value === 'string') return text(value);
  if (typeof value === 'boolean') return t(value ? 'assistant.yes' : 'assistant.no');
  if (typeof value === 'number') return argumentNumber(i18n.language, value);
  // JSON has no other scalar.
  if (typeof value !== 'object') return null;

  if (Array.isArray(value)) {
    const items: unknown[] = value;
    if (items.length === 0) return t('assistant.none');
    if (items.every((item) => typeof item === 'string')) return items.map(text).join(', ');
    return (
      <ul className="flex flex-col gap-1">
        {items.map((item, i) => (
          <li key={i} className="border-border border-s ps-2">
            <ArgumentValue name={name} value={item} names={names} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <dl>
      {Object.entries(value as Record<string, unknown>)
        // Matching keys mean nothing to the user.
        .filter(([key]) => !key.endsWith('Key'))
        .map(([key, field]) => (
          <div key={key}>
            <dt className="text-muted-foreground inline">{argumentLabel(t, key)}: </dt>
            <dd className="inline">
              <ArgumentValue name={key} value={field} names={names} />
            </dd>
          </div>
        ))}
    </dl>
  );
}
