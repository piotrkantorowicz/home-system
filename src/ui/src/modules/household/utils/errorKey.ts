/** The codes of `HouseholdErrorCodes` on the server, each with the key of its own text. */
const ERROR_KEYS = new Map([
  ['household.not_member', 'errors.not_member'],
  ['household.not_found', 'errors.not_found'],
  ['household.owner_required', 'errors.owner_required'],
  ['household.owner_or_adult_required', 'errors.owner_or_adult_required'],
  ['household.last_owner', 'errors.last_owner'],
  ['household.owner_role_not_allowed', 'errors.owner_role_not_allowed'],
  ['household.member_not_found', 'errors.member_not_found'],
  ['household.already_member', 'errors.already_member'],
  ['household.person_in_other_household', 'errors.person_in_other_household'],
  ['household.email_in_use', 'errors.email_in_use'],
  ['household.already_has_account', 'errors.already_has_account'],
  ['household.account_cannot_take_over', 'errors.account_cannot_take_over'],
  ['household.takeover_request_not_found', 'errors.takeover_request_not_found'],
  ['household.changed_meanwhile', 'errors.changed_meanwhile'],
  ['household.already_in_household', 'errors.already_in_household'],
  ['household.duplicate_invitation', 'errors.duplicate_invitation'],
  ['household.invitation_expired', 'errors.invitation_expired'],
  ['household.invitation_resolved', 'errors.invitation_resolved'],
  ['household.invitation_not_found', 'errors.invitation_not_found'],
]);

/** The translation key for a failed change. The server's own message is never shown. */
export function errorKey(error: unknown, fallback = 'save_error'): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return (typeof code === 'string' ? ERROR_KEYS.get(code) : undefined) ?? fallback;
}
