// Every key carries the authenticated subject and household, so a different person or household
// can never read another's cached financial rows.
export const investmentsQueryKeys = {
  all: () => ['investments'] as const,
  wallets: (subject: string | undefined, householdId: string | undefined) =>
    ['investments', 'wallets', subject, householdId] as const,
  wallet: (subject: string | undefined, householdId: string | undefined, id: string) =>
    ['investments', 'wallet', subject, householdId, id] as const,
  snapshots: (
    subject: string | undefined,
    householdId: string | undefined,
    id: string,
    page: number,
    pageSize: number,
  ) => ['investments', 'snapshots', subject, householdId, id, page, pageSize] as const,
  /** Every cached page and date of one wallet's balances. */
  snapshotsOf: (subject: string | undefined, householdId: string | undefined, id: string) =>
    ['investments', 'snapshots', subject, householdId, id] as const,
  snapshotsUpTo: (
    subject: string | undefined,
    householdId: string | undefined,
    id: string,
    to: string,
  ) => ['investments', 'snapshots', subject, householdId, id, 'to', to] as const,
  contributions: (
    subject: string | undefined,
    householdId: string | undefined,
    id: string,
    page: number,
    pageSize: number,
  ) => ['investments', 'contributions', subject, householdId, id, page, pageSize] as const,
  /** Every cached page of one wallet's deposits and withdrawals. */
  contributionsOf: (subject: string | undefined, householdId: string | undefined, id: string) =>
    ['investments', 'contributions', subject, householdId, id] as const,
  netWorth: (subject: string | undefined, householdId: string | undefined, scope: string) =>
    ['investments', 'net-worth', subject, householdId, scope] as const,
  netWorthHistory: (
    subject: string | undefined,
    householdId: string | undefined,
    scope: string,
    range: string,
  ) => ['investments', 'net-worth-history', subject, householdId, scope, range] as const,
} as const;
