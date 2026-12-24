import { Badge } from '@shared/components/ui';
import { cn } from '@shared/lib/utils';
import { cva, type VariantProps } from 'class-variance-authority';
import { useTranslation } from 'react-i18next';

import { useUnreadCount } from '../api/hooks/useUnreadCount';

const unreadBadgeVariants = cva('justify-center py-0', {
  variants: {
    size: {
      default: 'h-5 min-w-[1.25rem] px-1.5 text-[0.65rem]',
      /** For the corner of an icon button, where the default one hides the icon. */
      sm: 'text-label h-4 min-w-4 px-1 leading-none',
    },
  },
  defaultVariants: { size: 'default' },
});

interface UnreadBadgeProps extends VariantProps<typeof unreadBadgeVariants> {
  className?: string;
}

export function UnreadBadge({ className, size }: UnreadBadgeProps) {
  const { t } = useTranslation('notifications');
  const { data } = useUnreadCount();
  const total = data ? Number(data.total) : 0;
  if (total <= 0) return null;

  const label = total > 9 ? '9+' : String(total);

  return (
    <Badge
      variant="destructive"
      aria-label={t('inbox.subtitle_unread', { count: total })}
      className={cn(unreadBadgeVariants({ size }), className)}
    >
      {label}
    </Badge>
  );
}
