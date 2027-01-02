import type { components } from './api/generated/schema';

export type BudgetSummary = components['schemas']['BudgetDto'];
export type Account = components['schemas']['AccountDto'];
export type AccountVisibility = 'Household' | 'Personal';
export const BUDGET_CURRENCIES = ['PLN', 'EUR', 'USD'] as const;
export type BudgetCurrency = (typeof BUDGET_CURRENCIES)[number];
export type Expense = components['schemas']['ExpenseDto'];
export type ExpenseRevision = components['schemas']['ExpenseRevisionDto'];
export type FundingSource = 'Individual' | 'HouseholdFunds';
export type Category = components['schemas']['CategoryDto'];

export interface ExpenseFilters {
  page?: number;
  pageSize?: number;
  accountId?: string;
  category?: string;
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
  category: string;
  fundingSource: FundingSource | null;
  paidByPersonId: string | null;
  participantIds: string[];
  /** Optional short note (what the money was for); `null` or blank means none. */
  description?: string | null;
}

export type StatementPreview = components['schemas']['StatementPreviewDto'];
export type StatementCandidate = components['schemas']['StatementCandidateDto'];
export type ImportRowInput = components['schemas']['ImportExpenseRowRequest'];

export type Settlement = components['schemas']['SettlementDto'];
export type Repayment = components['schemas']['RepaymentDto'];

export interface RepaymentInput {
  fromPersonId: string;
  toPersonId: string;
  amount: string;
  paidOn: string;
  note: string | null;
}
