import { createContext, use } from 'react';

type NavigationRestriction = { allowedPaths: readonly string[]; reason: string } | null;

export const NavigationAccessContext = createContext<NavigationRestriction>(null);

export function useNavigationAccess() {
  const restriction = use(NavigationAccessContext);
  return {
    reason: restriction?.reason,
    canNavigate: (path: string) => !restriction || restriction.allowedPaths.includes(path),
  };
}
