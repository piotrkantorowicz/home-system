import { Banknote, Plus, Receipt, Scale, Tags, Wallet } from 'lucide-react';
import { lazy } from 'react';

import { BudgetLayout } from './components/BudgetLayout';
import { OpenBalanceNotice } from './components/OpenBalanceNotice';
import en from './locales/en.json';
import pl from './locales/pl.json';

import type { AppModule } from '@shared/lib/module-registry';

const BudgetPage = lazy(() => import('./pages/BudgetPage'));
const SettlementPage = lazy(() => import('./pages/SettlementPage'));
const EnvelopesPage = lazy(() => import('./pages/EnvelopesPage'));
const CategoriesPage = lazy(() => import('./pages/CategoriesPage'));
const ExpensesPage = lazy(() => import('./pages/ExpensesPage'));
const ExpenseDetailPage = lazy(() => import('./pages/ExpenseDetailPage'));
const IncomePage = lazy(() => import('./pages/IncomePage'));
const ImportPage = lazy(() => import('./pages/ImportPage'));

export const budgetModule: AppModule = {
  name: 'budget',
  translationKey: 'budget_nav',
  basePath: '/budget',
  icon: Wallet,
  description: 'Household envelopes and spending',
  descriptionKey: 'budget_description',
  mobileAction: { translationKey: 'add_expense', href: '/budget/expenses?add=1', icon: Plus },
  // Guests have no Budget access (server-enforced); this only hides the entry.
  householdRoles: ['Owner', 'Adult', 'Child'],
  localeNamespaces: ['budget'],
  i18nResources: { en: { budget: en }, pl: { budget: pl } },
  departureNotice: OpenBalanceNotice,
  navItems: [
    {
      name: 'Overview',
      href: '/budget',
      icon: Wallet,
      translationKey: 'overview_nav',
      mobileTab: true,
    },
    {
      name: 'Expenses',
      href: '/budget/expenses',
      icon: Receipt,
      translationKey: 'expenses_nav',
      mobileTab: true,
      activePaths: ['/budget/import'],
    },
    {
      name: 'Income',
      href: '/budget/income',
      icon: Banknote,
      translationKey: 'income',
    },
    {
      name: 'Settle up',
      href: '/budget/settlement',
      icon: Scale,
      translationKey: 'settlement_nav',
      tabTranslationKey: 'settlement_tab',
      mobileTab: true,
      // Shared debt is adult-only; children never see it.
      householdRoles: ['Owner', 'Adult'],
    },
    { name: 'Envelopes', href: '/budget/envelopes', icon: Wallet, translationKey: 'envelopes_nav' },
    {
      name: 'Categories',
      href: '/budget/categories',
      icon: Tags,
      translationKey: 'categories_title',
    },
  ],
  routes: [
    {
      Component: BudgetLayout,
      children: [
        { index: true, Component: BudgetPage, handle: { titleKey: 'budget:overview_nav' } },
        { path: 'expenses', Component: ExpensesPage, handle: { titleKey: 'budget:expenses_nav' } },
        {
          path: 'expenses/:id',
          Component: ExpenseDetailPage,
          handle: { titleKey: 'budget:expenses_nav' },
        },
        { path: 'income', Component: IncomePage, handle: { titleKey: 'budget:income' } },
        { path: 'import', Component: ImportPage, handle: { titleKey: 'budget:import_title' } },
        {
          path: 'settlement',
          Component: SettlementPage,
          handle: { titleKey: 'budget:settlement_nav' },
        },
        {
          path: 'envelopes',
          Component: EnvelopesPage,
          handle: { titleKey: 'budget:envelopes_nav' },
        },
        {
          path: 'categories',
          Component: CategoriesPage,
          handle: { titleKey: 'budget:categories_title' },
        },
      ],
    },
  ],
};
