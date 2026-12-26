import { rearmSessionLost } from '@shared/auth/sessionLost';
import { cn } from '@shared/lib/utils';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';

import { Button } from './Button';

import type { LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';

export type BannerVariant = 'success' | 'warning' | 'error' | 'info';

export interface BannerProps {
  variant: BannerVariant;
  title?: string;
  children?: ReactNode;
  /** Renders a ghost "Retry" button (error variant). */
  onRetry?: () => void;
  retryLabel?: string;
  /** Accessible name of the button, where several on one page have the same label. */
  retryName?: string;
  /** The retry is running. The button stays focusable, and does nothing. */
  retryBusy?: boolean;
  retryRef?: Ref<HTMLButtonElement>;
  className?: string;
}

const config: Record<BannerVariant, { token: string; icon: LucideIcon }> = {
  success: { token: '--color-good', icon: CircleCheck },
  warning: { token: '--color-warning', icon: TriangleAlert },
  error: { token: '--color-over', icon: CircleAlert },
  info: { token: '--color-primary', icon: Info },
};

export function Banner({
  variant,
  title,
  children,
  onRetry,
  retryLabel = 'Retry',
  retryName,
  retryBusy = false,
  retryRef,
  className,
}: BannerProps) {
  const { token, icon: Icon } = config[variant];

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-lg border p-4', className)}
      style={{
        background: `color-mix(in oklab, var(${token}) 12%, transparent)`,
        borderColor: `color-mix(in oklab, var(${token}) 28%, transparent)`,
      }}
    >
      <Icon
        className="mt-0.5 size-4 shrink-0"
        style={{ color: `var(${token})` }}
        strokeWidth={2.2}
      />
      <div className="text-label min-w-0 flex-1">
        {title ? (
          <div className="font-bold" style={{ color: `var(${token})` }}>
            {title}
          </div>
        ) : null}
        {children ? <div className={cn(title && 'mt-1', 'text-text-2')}>{children}</div> : null}
        {onRetry ? (
          <Button
            ref={retryRef}
            // A banner may sit inside a form: Retry must not submit it.
            type="button"
            size="xs"
            variant="ghost"
            className="mt-2 -ml-2 aria-disabled:cursor-default aria-disabled:opacity-50"
            aria-label={retryName}
            aria-disabled={retryBusy || undefined}
            aria-busy={retryBusy || undefined}
            onClick={() => {
              if (retryBusy) return;
              // Retrying is the user asking: a refused session may be shown again.
              rearmSessionLost();
              onRetry();
            }}
          >
            {retryLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
