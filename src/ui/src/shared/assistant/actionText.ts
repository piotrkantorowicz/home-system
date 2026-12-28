import { formatDate, formatMonth, toDate } from '@shared/lib/format';

import type { TFunction } from 'i18next';

/** A tool name is `verb_object`; anything else is not looked up, as `.` and `:` mean something to i18next. */
const TOOL_NAME = /^[a-z]+(_[a-z]+)+$/;

/** The codes the server sends with a failed tool; see `tool_result` in the assistant design. */
const REASONS = [
  'invalid',
  'not_found',
  'forbidden',
  'conflict',
  'rule',
  'rejected',
  'not_available',
  'unexpected',
];

/** What a tool does, in the user's language. */
export function actionName(t: TFunction, tool: string): string {
  return TOOL_NAME.test(tool)
    ? t([`assistant.tools.${tool}`, 'assistant.other_action'])
    : t('assistant.other_action');
}

/** An argument name is a plain camelCase word, for the same reason. */
const ARGUMENT_NAME = /^[a-z][A-Za-z0-9]*$/;

/** What a value on the confirm card is, in the user's language. */
export function argumentLabel(t: TFunction, argument: string): string {
  return ARGUMENT_NAME.test(argument)
    ? t([`assistant.arguments.${argument}`, 'assistant.other_value'])
    : t('assistant.other_value');
}

/** The codes the tools take, by argument, so that a name or a note that equals a code stays as it is. */
const CODES: Record<string, readonly string[]> = {
  activityLevel: ['Sedentary', 'LightlyActive', 'ModeratelyActive', 'VeryActive', 'ExtraActive'],
  category: [
    'Groceries',
    'Housing',
    'Utilities',
    'Transport',
    'Health',
    'Leisure',
    'Education',
    'Other',
  ],
  direction: ['Deposit', 'Withdrawal'],
  fundingSource: ['Individual', 'HouseholdFunds'],
  gender: ['Male', 'Female', 'Other'],
  kind: ['Brokerage', 'IKE', 'IKZE', 'PPK', 'TreasuryBonds', 'Savings', 'Cash'],
  scope: ['shared', 'personal'],
  visibility: ['Private', 'Household', 'Public', 'Shared', 'Personal'],
  weeklySummaryDayOfWeek: [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ],
};

/** A fixed code in the user's language; any other text as it was sent. */
export function argumentValue(t: TFunction, argument: string, value: string): string {
  const codes = Object.hasOwn(CODES, argument) ? CODES[argument] : undefined;
  // The server ignores case and outer spaces, so the model may send `deposit`.
  const sent = value.trim().toLowerCase();
  const code = codes?.find((known) => known.toLowerCase() === sent);
  return code === undefined ? value : t(`assistant.values.${argument}.${code}`);
}

/** The arguments that hold a day, so that a name or a note that looks like one stays as it is. */
const DAYS = ['asOf', 'date', 'dateOfBirth', 'from', 'occurredOn', 'paidOn', 'to'];

/** `argumentValue`, with days and months written out. One that does not exist stays as it was sent. */
export function argumentText(t: TFunction, lang: string, argument: string, value: string): string {
  if (toDate(value)) {
    if (DAYS.includes(argument) && /^\d{4}-\d{2}-\d{2}$/.test(value))
      return formatDate(value, lang);
    if (argument === 'month' && /^\d{4}-\d{2}$/.test(value)) return formatMonth(value, lang);
  }
  return argumentValue(t, argument, value);
}

/** Why a step failed; the general text when there is no code, or one this build does not know. */
export function failureReason(t: TFunction, reason: string | undefined): string {
  const code = reason !== undefined && REASONS.includes(reason) ? reason : 'unexpected';
  return t(`assistant.reason.${code}`);
}
