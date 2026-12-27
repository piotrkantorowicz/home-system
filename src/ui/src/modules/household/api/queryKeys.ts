export const householdQueryKeys = {
  all: () => ['household'] as const,
  /** Every person's `me`, for a change that does not know who is signed in. */
  anyMe: () => ['household', 'me'] as const,
  me: (subject: string | undefined) => ['household', 'me', subject] as const,
  invitations: (id: string, subject: string | undefined) =>
    ['household', 'invitations', id, subject] as const,
  mine: (subject: string | undefined) => ['household', 'invitations', 'mine', subject] as const,
  takeoverRequests: (subject: string | undefined) =>
    ['household', 'takeover-requests', subject] as const,
} as const;
