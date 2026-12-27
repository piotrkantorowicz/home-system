import { cn } from '@shared/lib/utils';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import type { ToastItem, ToastVariant } from '@shared/context/ToastContext';
import type { LucideIcon } from 'lucide-react';

interface VariantConfig {
  icon: LucideIcon;
  containerClass: string;
  iconClass: string;
  progressClass: string;
  role: 'alert' | 'status';
  ariaLive: 'assertive' | 'polite';
}

const VARIANT_CONFIG: Record<ToastVariant, VariantConfig> = {
  success: {
    icon: CheckCircle2,
    containerClass: 'border-good/40',
    iconClass: 'text-good',
    progressClass: 'bg-good',
    role: 'status',
    ariaLive: 'polite',
  },
  error: {
    icon: XCircle,
    containerClass: 'border-destructive/40',
    iconClass: 'text-destructive',
    progressClass: 'bg-destructive',
    role: 'alert',
    ariaLive: 'assertive',
  },
  warning: {
    icon: AlertTriangle,
    containerClass: 'border-warning/40',
    iconClass: 'text-warning',
    progressClass: 'bg-warning',
    role: 'alert',
    ariaLive: 'assertive',
  },
  info: {
    icon: Info,
    containerClass: 'border-primary/40',
    iconClass: 'text-primary',
    progressClass: 'bg-primary',
    role: 'status',
    ariaLive: 'polite',
  },
};

const EXIT_DURATION_MS = 250;

interface ToastItemProps {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}

function ToastItemComponent({ toast, onDismiss }: ToastItemProps) {
  const { t } = useTranslation();
  const [exiting, setExiting] = useState(false);
  const dismissedRef = useRef(false);
  const config = VARIANT_CONFIG[toast.variant];
  const Icon = config.icon;

  const handleDismiss = () => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    setExiting(true);
    setTimeout(() => {
      onDismiss(toast.id);
    }, EXIT_DURATION_MS);
  };

  // Effect Event: the timer always calls the latest handleDismiss without the
  // effect re-arming when the handler identity changes.
  const dismissOnTimeout = useEffectEvent(handleDismiss);

  useEffect(() => {
    if (toast.duration <= 0) return;
    const timer = setTimeout(dismissOnTimeout, toast.duration);
    return () => {
      clearTimeout(timer);
    };
  }, [toast.duration]);

  return (
    <div
      role={config.role}
      aria-live={config.ariaLive}
      className={cn(
        'bg-card relative flex w-full items-start gap-3 overflow-hidden rounded-lg border p-4 shadow-lg md:w-80',
        'transition-[transform,opacity] ease-in-out',
        config.containerClass,
        exiting
          ? 'translate-x-4 opacity-0 duration-[250ms]'
          : 'animate-toast-slide-in translate-x-0 opacity-100',
      )}
    >
      <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', config.iconClass)} aria-hidden />

      <div className="flex-1">
        <p className="text-foreground text-sm leading-snug font-medium">{toast.message}</p>
        {toast.action ? (
          <button
            type="button"
            onClick={() => {
              toast.action?.onClick();
              handleDismiss();
            }}
            className="border-border text-foreground hover:bg-muted touch-target relative mt-2 h-7 rounded-sm border px-2.5 text-xs font-bold transition-colors"
          >
            {toast.action.label}
          </button>
        ) : null}
      </div>

      <button
        type="button"
        onClick={handleDismiss}
        aria-label={t('common.dismiss_notification')}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring touch-target relative -mt-1 -mr-1 rounded-md p-1 transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <X className="h-4 w-4" />
      </button>

      {/* Auto-dismiss progress bar */}
      {toast.duration > 0 && (
        <div
          aria-hidden
          className={cn('absolute right-0 bottom-0 left-0 h-0.5 origin-left', config.progressClass)}
          style={{ animation: `toast-progress ${String(toast.duration)}ms linear forwards` }}
        />
      )}
    </div>
  );
}

export interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  const { t } = useTranslation();
  if (toasts.length === 0) return null;

  return createPortal(
    <div
      role="region"
      aria-label={t('common.notifications')}
      // Below md it stays clear of the tab bar, by as much as the page content does.
      className="pointer-events-none fixed right-4 bottom-28 left-4 z-[9999] flex flex-col gap-2 md:bottom-4 md:left-auto"
    >
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto">
          <ToastItemComponent toast={toast} onDismiss={onDismiss} />
        </div>
      ))}
    </div>,
    document.body,
  );
}
