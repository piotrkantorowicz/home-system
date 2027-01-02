import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@shared/components/ui';
import { focusHeadingWhenGone } from '@shared/lib/focusHeadingWhenGone';
import { Ellipsis } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { OTHER_CATEGORY } from '../lib/categories';

import { CategoryIcon } from './CategoryIcon';

import type { Category } from '../types';

interface CategoryRowProps {
  category: Category;
  name: string;
  /** Only adults change categories; the server enforces it. */
  canChange: boolean;
  busy: boolean;
  onEdit: () => void;
  onToggleArchive: () => void;
}

/** One category: its icon, its name and, for an adult, what can be done with it. */
export function CategoryRow({
  category,
  name,
  canChange,
  busy,
  onEdit,
  onToggleArchive,
}: CategoryRowProps) {
  const { t } = useTranslation('budget');
  return (
    <li className="flex min-h-16 items-center gap-3 px-4 py-2">
      <CategoryIcon category={category} />
      <p className="text-body min-w-0 flex-1 font-semibold break-words">{name}</p>
      {canChange &&
        (category.isArchived ? (
          <Button
            ref={focusHeadingWhenGone}
            variant="outline"
            size="sm"
            disabled={busy}
            aria-label={t('restore_named', { name })}
            onClick={onToggleArchive}
          >
            {t('restore')}
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                ref={focusHeadingWhenGone}
                variant="ghost"
                size="icon"
                aria-label={t('envelope_actions', { name })}
              >
                <Ellipsis className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onEdit}>{t('edit')}</DropdownMenuItem>
              {category.code !== OTHER_CATEGORY && (
                <DropdownMenuItem disabled={busy} onSelect={onToggleArchive}>
                  {t('archive')}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ))}
    </li>
  );
}
