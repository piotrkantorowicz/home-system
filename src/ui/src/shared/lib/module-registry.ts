import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router-dom';

/** `handle` of a page route: the i18n key of the page name shown in the browser title. */
export interface PageHandle {
  titleKey: string;
}

/** Reserved `group` value: listed in the command palette but left out of the module's nav,
 * because the shell already links the page (e.g. Settings). */
export const NAV_GROUP_SETTINGS = '__settings__';

/** A part of a page, e.g. one of its tabs, that the command palette finds and opens. */
export interface NavSearchTarget {
  /** i18n key of the name that finds it. */
  translationKey: string;
  href: string;
  /** Household roles that do not have this part. People without a household have it. */
  hiddenFromRoles?: readonly string[];
}

export interface NavItem {
  name: string;
  href: string;
  icon: LucideIcon;
  translationKey: string;
  /** i18n key of a shorter label for the phone tab, where the full one does not fit. */
  tabTranslationKey?: string;
  /** Parts of the page that also find the item in the command palette, which then opens that part. */
  searchTargets?: readonly NavSearchTarget[];
  Badge?: ComponentType;
  /** Paths of sub-pages that lie outside `href` and still belong to this item, e.g. `/budget/import`. */
  activePaths?: readonly string[];
  /**
   * Section-panel group heading, as an i18n key (resolved with `t()`), e.g.
   * `"nav_groups.plan"`. Omit to fall into the first, unlabeled group — so a
   * module that hasn't adopted grouping yet keeps working. Use
   * `NAV_GROUP_SETTINGS` to keep the item out of the module nav.
   */
  group?: string;
  /**
   * Show the item as a bottom tab on phones (at most five slots including the module's
   * `mobileAction` and the More button; extra tabs overflow into More). Items without it live in More.
   */
  mobileTab?: boolean;
  /**
   * Household roles that see this item; omit for every role the module admits. Hiding is
   * cosmetic — the API enforces access.
   */
  householdRoles?: readonly string[];
}

/** The person whose membership a Leave or Remove dialog is about to end. */
export interface DepartureNoticeProps {
  personId: string;
  name: string;
  /** The signed-in person is the one leaving. */
  isSelf: boolean;
}

export interface AppModule {
  name: string;
  translationKey: string;
  description?: string;
  /** i18n key of the one-line summary shown under the module name in the module switcher. */
  descriptionKey?: string;
  /**
   * Where the app shell lists the module. `switcher` (default): a product module in the sidebar's
   * module switcher, with its `navItems` as the sidebar nav. `footer`: a destination pinned in the
   * sidebar footer (Household, Notifications, Admin); its first nav item's `Badge` is the counter.
   */
  placement?: 'switcher' | 'footer';
  /** A primary action shown as the raised centre button of the phone tab bar (e.g. Budget → Add expense). */
  mobileAction?: { translationKey: string; href: string; icon: LucideIcon };
  basePath: string;
  icon: LucideIcon;
  /**
   * Token role (the `roles` claim) required to see the module in the rail,
   * switcher and command palette. Hiding is cosmetic — the API enforces access.
   */
  requiredRole?: string;
  /**
   * Household roles (`Owner`, `Adult`, `Child`, `Guest`) that may see the module. Omit for every
   * role. Hiding is cosmetic — the API enforces access.
   */
  householdRoles?: readonly string[];
  routes: RouteObject[];
  navItems: NavItem[];
  dashboardWidgets?: ComponentType[];
  /**
   * Shown in the dialog that ends a membership: what this module still holds open for that person.
   * It informs and never blocks.
   */
  departureNotice?: ComponentType<DepartureNoticeProps>;
  localeNamespaces: string[];
  i18nResources: {
    en: Record<string, unknown>;
    pl: Record<string, unknown>;
  };
}

const modules: AppModule[] = [];

export function registerModule(mod: AppModule): void {
  if (!modules.find((m) => m.name === mod.name)) {
    modules.push(mod);
  }
}

export function getModules(): readonly AppModule[] {
  return modules;
}
