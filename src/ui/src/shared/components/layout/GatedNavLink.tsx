import { useNavigationAccess } from '@shared/context/NavigationAccessContext';
import { cn } from '@shared/lib/utils';
import { Link, useLocation } from 'react-router-dom';

import { isNavItemActive } from './navModel';

import type { ReactNode } from 'react';

export interface GatedNavLinkProps {
  href: string;
  end: boolean;
  /** Sub-pages outside `href` that highlight the link too. */
  activePaths?: readonly string[] | undefined;
  className: (active: boolean) => string;
  /** Called after a navigation click, e.g. to close the sheet the link sits in. */
  onNavigate?: () => void;
  children: ReactNode;
}

/**
 * A nav link that honours the navigation restriction (household not set up yet): destinations
 * other than the allowed one render as a disabled, explained placeholder instead of a link.
 */
export function GatedNavLink({
  href,
  end,
  activePaths,
  className,
  onNavigate,
  children,
}: GatedNavLinkProps) {
  const access = useNavigationAccess();
  const { pathname } = useLocation();
  const active = isNavItemActive(pathname, { href, end, activePaths });

  if (!access.canNavigate(href)) {
    return (
      <span
        aria-disabled="true"
        title={access.reason}
        className={cn(className(false), 'cursor-not-allowed opacity-40')}
      >
        {children}
      </span>
    );
  }

  return (
    <Link
      to={href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={className(active)}
    >
      {children}
    </Link>
  );
}
