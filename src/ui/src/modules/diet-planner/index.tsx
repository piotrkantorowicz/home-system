import { NAV_GROUP_SETTINGS } from '@shared/lib/module-registry';
import {
  Home,
  Package,
  BookOpen,
  CalendarDays,
  Upload,
  ShoppingCart,
  BarChart2,
  Droplets,
  Target,
  SlidersHorizontal,
} from 'lucide-react';
import { lazy } from 'react';
import { Navigate } from 'react-router-dom';

import en from './locales/en.json';
import pl from './locales/pl.json';

import type { AppModule } from '@shared/lib/module-registry';

const WritersOnly = lazy(() =>
  import('./components/WritersOnly').then((m) => ({ default: m.WritersOnly })),
);
const Dashboard = lazy(() => import('./pages/Dashboard'));
const ProductList = lazy(() => import('./pages/products/ProductList'));
const ProductCreate = lazy(() => import('./pages/products/ProductCreate'));
const ProductEdit = lazy(() => import('./pages/products/ProductEdit'));
const ProductDetail = lazy(() => import('./pages/products/ProductDetail'));
const RecipeList = lazy(() => import('./pages/recipes/RecipeList'));
const RecipeCreate = lazy(() => import('./pages/recipes/RecipeCreate'));
const RecipeEdit = lazy(() => import('./pages/recipes/RecipeEdit'));
const RecipeDetail = lazy(() => import('./pages/recipes/RecipeDetail'));
const Calendar = lazy(() => import('./pages/Calendar'));
const ShoppingList = lazy(() => import('./pages/ShoppingList'));
const ImportWizard = lazy(() => import('./pages/diet-plans/ImportWizard'));
const NutritionSummary = lazy(() => import('./pages/NutritionSummary'));
const Profile = lazy(() => import('./pages/Profile'));
const Hydration = lazy(() => import('./pages/Hydration'));

// The control kit is a developer gallery. The import stays inside the check, so that a production build emits no chunk for it.
const devRoutes = import.meta.env.DEV
  ? [{ path: 'control-kit', Component: lazy(() => import('./pages/ControlKit')) }]
  : [];

export const dietPlannerModule: AppModule = {
  name: 'diet-planner',
  translationKey: 'common.diet_planner',
  description: 'Track your diet, plan meals, and monitor nutrition',
  descriptionKey: 'diet_planner_description',
  basePath: '/diet-planner',
  icon: CalendarDays,
  localeNamespaces: ['diet-planner'],
  i18nResources: {
    en: { 'diet-planner': en },
    pl: { 'diet-planner': pl },
  },
  navItems: [
    // Plan
    {
      name: 'Today',
      href: '/diet-planner',
      mobileTab: true,
      icon: Home,
      translationKey: 'dashboard.today_title',
      tabTranslationKey: 'mobile_tabs.dashboard',
      group: 'nav_groups.plan',
    },
    {
      name: 'Meal plan',
      href: '/diet-planner/calendar',
      mobileTab: true,
      icon: CalendarDays,
      translationKey: 'common.meal_plan',
      tabTranslationKey: 'mobile_tabs.meal_plan',
      group: 'nav_groups.plan',
    },
    {
      name: 'Import plan',
      href: '/diet-planner/import',
      icon: Upload,
      translationKey: 'import_wizard.title',
      group: 'nav_groups.plan',
      // The server refuses a guest's import.
      householdRoles: ['Owner', 'Adult', 'Child'],
    },
    // Library
    {
      name: 'Products',
      href: '/diet-planner/products',
      icon: Package,
      translationKey: 'common.products',
      group: 'nav_groups.library',
    },
    {
      name: 'Recipes',
      href: '/diet-planner/recipes',
      mobileTab: true,
      icon: BookOpen,
      translationKey: 'common.recipes',
      group: 'nav_groups.library',
    },
    {
      name: 'Shopping list',
      href: '/diet-planner/shopping-list',
      mobileTab: true,
      icon: ShoppingCart,
      translationKey: 'common.shopping_list',
      tabTranslationKey: 'mobile_tabs.shopping_list',
      group: 'nav_groups.library',
    },
    // Track
    {
      name: 'Nutrition',
      href: '/diet-planner/nutrition',
      icon: BarChart2,
      translationKey: 'nutrition_page.title',
      group: 'nav_groups.track',
    },
    {
      name: 'Water',
      href: '/diet-planner/hydration',
      icon: Droplets,
      translationKey: 'hydration.title',
      group: 'nav_groups.track',
    },
    {
      name: 'Diet settings',
      href: '/diet-planner/profile#goals',
      icon: Target,
      translationKey: 'common.diet_settings',
      searchTargets: [
        { translationKey: 'profile.tab_profile', href: '/diet-planner/profile#profile' },
        { translationKey: 'profile.tab_goals', href: '/diet-planner/profile#goals' },
        {
          translationKey: 'profile.tab_meal_times',
          href: '/diet-planner/profile#meal-times',
          // The page leaves this tab out for a guest.
          hiddenFromRoles: ['Guest'],
        },
        { translationKey: 'profile.tab_water', href: '/diet-planner/profile#water' },
        { translationKey: 'profile.tab_reminders', href: '/diet-planner/profile#reminders' },
      ],
      group: 'nav_groups.track',
    },
    // Command palette only: the shell links Settings in every module
    {
      name: 'Settings',
      href: '/settings/app',
      icon: SlidersHorizontal,
      translationKey: 'common.shell.settings',
      group: NAV_GROUP_SETTINGS,
    },
  ],
  routes: [
    { index: true, Component: Dashboard, handle: { titleKey: 'dashboard.today_title' } },
    { path: 'products', Component: ProductList, handle: { titleKey: 'common.products' } },
    {
      Component: WritersOnly,
      children: [
        {
          path: 'products/new',
          Component: ProductCreate,
          handle: { titleKey: 'product_form.create_title' },
        },
        {
          path: 'recipes/new',
          Component: RecipeCreate,
          handle: { titleKey: 'recipe_form.create_title' },
        },
        { path: 'import', Component: ImportWizard, handle: { titleKey: 'import_wizard.title' } },
      ],
    },
    { path: 'products/:id', Component: ProductDetail, handle: { titleKey: 'common.products' } },
    {
      path: 'products/:id/edit',
      Component: ProductEdit,
      handle: { titleKey: 'product_form.edit_title' },
    },
    { path: 'recipes', Component: RecipeList, handle: { titleKey: 'common.recipes' } },
    { path: 'recipes/:id', Component: RecipeDetail, handle: { titleKey: 'common.recipes' } },
    {
      path: 'recipes/:id/edit',
      Component: RecipeEdit,
      handle: { titleKey: 'recipe_form.edit_title' },
    },
    { path: 'calendar', Component: Calendar, handle: { titleKey: 'common.meal_plan' } },
    {
      path: 'shopping-list',
      Component: ShoppingList,
      handle: { titleKey: 'common.shopping_list' },
    },
    {
      path: 'nutrition',
      Component: NutritionSummary,
      handle: { titleKey: 'nutrition_page.title' },
    },
    { path: 'profile', Component: Profile, handle: { titleKey: 'common.diet_settings' } },
    { path: 'hydration', Component: Hydration, handle: { titleKey: 'hydration.title' } },
    { path: 'settings/app', element: <Navigate to="/settings/app" replace /> },
    { path: 'preferences', element: <Navigate to="/settings/app" replace /> },
    ...devRoutes,
  ],
};
