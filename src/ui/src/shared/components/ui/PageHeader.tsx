import { cn } from '@shared/lib/utils';
import { Link } from 'react-router-dom';

import type { ReactNode } from 'react';

export interface PageContainerProps {
  children: ReactNode;
  /** `narrow` centres the content at a reading width. All pages of a module use the same one, so the title never jumps. */
  width?: 'default' | 'narrow';
  className?: string;
}

const widthClass = { default: '', narrow: 'mx-auto max-w-[760px]' } as const;

/**
 * The stable page body: 1120px max, centred in the main area, 16px padding on phones
 * and 40/48px on desktop. Every page shares this frame, so titles keep one origin per module and
 * viewport. Budget, Diet planner and Settings use the full width; Household, Investments and
 * Notifications pass `width="narrow"`.
 */
export function PageContainer({ children, width = 'default', className }: PageContainerProps) {
  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 py-4 md:px-12 md:py-10">
      <div className={cn(widthClass[width], className)}>{children}</div>
    </div>
  );
}

export interface PageHeaderProps {
  /** The page title; equals the nav label. */
  title: string;
  /** One line under the title, e.g. a date or range. */
  subtitle?: string | undefined;
  /** Parent trail; the last crumb is the current page and is not a link. */
  breadcrumb?: readonly { label: string; href?: string }[];
  /** What does not fit a line of text, under the subtitle: badges or a link. */
  details?: ReactNode;
  /** At most one primary (filled) button plus secondary (outlined) ones, all `size="xl"`; wraps on narrow screens. */
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  subtitle,
  breadcrumb,
  details,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn('mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3', className)}
    >
      <div className="max-w-full min-w-0">
        {breadcrumb && breadcrumb.length > 0 ? (
          <nav aria-label="Breadcrumb" className="text-muted-foreground text-label mb-1">
            <ol className="flex flex-wrap items-center gap-1">
              {breadcrumb.map((crumb, i) => (
                <li key={`${crumb.label}-${String(i)}`} className="flex items-center gap-1">
                  {i > 0 ? <span aria-hidden="true">›</span> : null}
                  {crumb.href && i < breadcrumb.length - 1 ? (
                    <Link
                      to={crumb.href}
                      className="hover:text-foreground underline-offset-2 hover:underline"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span aria-current={i === breadcrumb.length - 1 ? 'page' : undefined}>
                      {crumb.label}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <h1 className="text-title font-bold tracking-tight wrap-break-word">{title}</h1>
        {subtitle ? <p className="text-body text-muted-foreground">{subtitle}</p> : null}
        {details ? <div className="mt-2">{details}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
