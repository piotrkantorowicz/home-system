import type { components } from './api/generated/schema';

export type BudgetSummary = components['schemas']['BudgetDto'];
export type Account = components['schemas']['AccountDto'];
export type AccountVisibility = 'Household' | 'Personal';
export const BUDGET_CURRENCIES = ['PLN', 'EUR', 'USD'] as const;
export type BudgetCurrency = (typeof BUDGET_CURRENCIES)[number];
export type Expense = components['schemas']['ExpenseDto'];
export type ExpenseLine = components['schemas']['ExpenseLineDto'];
export type ExpenseRevision = components['schemas']['ExpenseRevisionDto'];
export type FundingSource = 'Individual' | 'HouseholdFunds';
export type Category = components['schemas']['CategoryDto'];

export interface ExpenseFilters {
  page?: number;
  pageSize?: number;
  accountId?: string;
  /** An expense matches with any of its categories. */
  categories?: string[];
  amount?: string;
  from?: string;
  to?: string;
  excludeId?: string;
  includeVoided?: boolean;
  search?: string;
  scope?: 'shared' | 'personal';
  ownerPersonId?: string;
}

export interface ExpenseInput {
  accountId: string;
  amount: string;
  occurredOn: string;
  /** One of the two: a category, or the lines of a split. One line ends the split of a saved expense. */
  category: string | null;
  lines: ExpenseLine[] | null;
  /** In a correction an empty one clears it. */
  merchant: string | null;
  fundingSource: FundingSource | null;
  paidByPersonId: string | null;
  participantIds: string[];
  /** Optional short note (what the money was for); `null` or blank means none. */
  description?: string | null;
}

export type StatementPreview = components['schemas']['StatementPreviewDto'];
export type StatementCandidate = components['schemas']['StatementCandidateDto'];
export type ImportRowInput = components['schemas']['ImportExpenseRowRequest'];

export type Income = components['schemas']['IncomeDto'];

export interface IncomeFilters {
  scope: 'shared' | 'personal';
  ownerPersonId?: string;
  from?: string;
  to?: string;
  includeVoided?: boolean;
  page: number;
  pageSize: number;
}

export interface IncomeInput {
  amount: string;
  receivedOn: string;
  source: string;
  note: string | null;
}

export type Settlement = components['schemas']['SettlementDto'];
export type Repayment = components['schemas']['RepaymentDto'];

export interface RepaymentInput {
  fromPersonId: string;
  toPersonId: string;
  amount: string;
  paidOn: string;
  note: string | null;
}
