import { cn } from '@shared/lib/utils';
import { createElement } from 'react';

import { categoryColour, categoryIcon } from '../lib/categories';

interface CategoryIconProps {
  category: { icon: string; colour: string } | undefined;
}

/** The tile in front of a row: the category's icon on its own colour. The name is always written beside it. */
export function CategoryIcon({ category }: CategoryIconProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-lg',
        categoryColour(category?.colour).tile,
      )}
    >
      {createElement(categoryIcon(category?.icon), { className: 'size-5' })}
    </span>
  );
}
