import { initI18n } from '@shared/lib/i18n';
import i18n from 'i18next';

import {
  actionName,
  argumentLabel,
  argumentNumber,
  argumentText,
  argumentValue,
  failureReason,
} from './actionText';

interface Schema {
  properties?: Record<string, Schema>;
  items?: Schema;
  enum?: (string | null)[];
}

interface Tool {
  name: string;
  inputSchema: Schema;
  annotations: { readOnlyHint?: boolean | null } | null;
}

// The catalog `tools/list` serves; a backend test fails when it and these files differ.
const catalogs = import.meta.glob<Tool[]>(
  '../../../../Modules/*/*.IntegrationTests/Mcp/tool-schemas.json',
  { eager: true, import: 'default' },
);
const toolProjects = import.meta.glob('../../../../Modules/*/*.Mcp/*.csproj', { query: '?raw' });
// The codes themselves: the catalog names most of them only in a description.
const enums = import.meta.glob<string>('../../../../Modules/*/*.Domain/ValueObjects/*.cs', {
  eager: true,
  query: '?raw',
  import: 'default',
});
const catalog = Object.values(catalogs).flat();
const tools = catalog.map((tool) => tool.name);

/** The arguments the card shows for a tool; it hides these two, and matching keys inside a value. */
function shownArguments({ inputSchema }: Tool): string[] {
  const inside = (schema: Schema): string[] => [
    ...Object.entries(schema.properties ?? {})
      .filter(([name]) => !name.endsWith('Key'))
      .flatMap(([name, value]) => [name, ...inside(value)]),
    ...(schema.items ? inside(schema.items) : []),
  ];
  return Object.entries(inputSchema.properties ?? {})
    .filter(([name]) => name !== 'operationKey' && name !== 'previewToken')
    .flatMap(([name, value]) => [name, ...inside(value)]);
}

// Everything that is not read-only is held for confirmation.
const held = catalog.filter((tool) => tool.annotations?.readOnlyHint !== true);

describe('actionText', () => {
  beforeAll(() => {
    initI18n([]);
  });

  it('reads the catalog of every module that has tools', () => {
    expect(tools.length).toBeGreaterThan(0);
    expect(Object.keys(catalogs)).toHaveLength(Object.keys(toolProjects).length);
  });

  it.each(['en', 'pl'])('names every tool in %s', (lng) => {
    const t = i18n.getFixedT(lng);

    const unnamed = tools.filter((tool) => actionName(t, tool) === t('assistant.other_action'));

    expect(unnamed).toEqual([]);
  });

  it('finds nested arguments of the tools that are held', () => {
    const names = held.flatMap(shownArguments);

    expect(names).toEqual(expect.arrayContaining(['currency', 'plan', 'recipes', 'fiberPer100g']));
    expect(names).not.toContain('operationKey');
  });

  it.each(['en', 'pl'])('labels every argument of a held tool in %s', (lng) => {
    const t = i18n.getFixedT(lng);

    const unlabelled = held.flatMap((tool) =>
      shownArguments(tool)
        .filter((name) => argumentLabel(t, name) === t('assistant.other_value'))
        .map((name) => `${tool.name}: ${name}`),
    );

    expect(unlabelled).toEqual([]);
  });

  it.each(['brandNew', 'constructor', 'toString', 'a.b:c', ''])(
    'calls the unknown argument "%s" another value',
    (name) => {
      expect(argumentLabel(i18n.getFixedT('en'), name)).toBe('Other value');
    },
  );

  it.each([
    ['visibility', 'Household', 'Household', 'Gospodarstwo'],
    ['visibility', 'Shared', 'Shared with the household', 'Wspólny dla gospodarstwa'],
    ['visibility', 'Personal', 'Personal', 'Osobista'],
    ['direction', 'Deposit', 'Deposit', 'Wpłata'],
    ['fundingSource', 'HouseholdFunds', 'Household funds', 'Wspólne środki domu'],
    ['category', 'Groceries', 'Groceries', 'Zakupy spożywcze'],
    ['gender', 'Other', 'Other', 'Inna'],
    ['activityLevel', 'ModeratelyActive', 'Moderately Active', 'Umiarkowanie aktywny'],
    ['scope', 'shared', 'Shared', 'Wspólne'],
    ['scope', 'personal', 'Personal', 'Osobiste'],
    ['kind', 'TreasuryBonds', 'Treasury bonds', 'Obligacje skarbowe'],
    ['weeklySummaryDayOfWeek', 'Sunday', 'Sunday', 'Niedziela'],
    ['institution', 'PKOBP', 'PKO BP', 'PKO BP'],
    ['institution', 'Other', 'Other', 'Inna'],
  ])('shows the %s code %s as text in both languages', (argument, code, en, pl) => {
    expect(argumentValue(i18n.getFixedT('en'), argument, code)).toBe(en);
    expect(argumentValue(i18n.getFixedT('pl'), argument, code)).toBe(pl);
  });

  it.each([
    ['occurredOn', '2026-12-22', '22 Dec 2026', '22 gru 2026'],
    ['month', '2026-12', 'December 2026', 'grudzień 2026'],
    ['direction', 'Deposit', 'Deposit', 'Wpłata'],
  ])('writes out the %s %s in both languages', (argument, value, en, pl) => {
    expect(argumentText(i18n.getFixedT('en'), 'en', argument, value)).toBe(en);
    expect(argumentText(i18n.getFixedT('pl'), 'pl', argument, value)).toBe(pl);
  });

  it.each([
    ['name', '2026-12-22'],
    ['note', '2026-12'],
    ['date', '2026-02-30'],
    ['date', '0026-12-22'],
    ['month', '0026-12'],
    ['date', 'tomorrow'],
  ])('leaves the %s "%s" as it was sent, not as a date', (argument, value) => {
    expect(argumentText(i18n.getFixedT('pl'), 'pl', argument, value)).toBe(value);
  });

  it('writes money in the language, with both decimals', () => {
    const t = i18n.getFixedT('pl');

    expect(argumentText(t, 'pl', 'amount', '1234.5')).toBe('1\u202f234,50');
    expect(argumentText(t, 'en', 'amount', '1234.50', false)).toBe('1,234.50');
  });

  // The card must never show another amount than Confirm sends.
  it.each([
    ['amount', '12.345'],
    ['amount', '12,50'],
    ['amount', '1e3'],
    ['note', '12.50'],
  ])('leaves the %s "%s" as it was sent, not as money', (argument, value) => {
    expect(argumentText(i18n.getFixedT('pl'), 'pl', argument, value)).toBe(value);
  });

  it('never rounds a number', () => {
    expect(argumentNumber('pl', 72.4567)).toBe('72,4567');
    expect(argumentNumber('en', 72.4567)).toBe('72.4567');
    expect(argumentNumber('pl', 2100)).toBe('2100');
  });

  it('knows a code however the model spells its case, as the server does', () => {
    expect(argumentValue(i18n.getFixedT('pl'), 'direction', ' deposit ')).toBe('Wpłata');
  });

  it.each([
    ['category', 'Pets'],
    ['category', 'constructor'],
    ['category', 'a.b:c'],
    ['name', 'Shared'],
    ['note', 'Deposit'],
    ['constructor', 'name'],
  ])('leaves the %s "%s" as it was sent', (argument, value) => {
    expect(argumentValue(i18n.getFixedT('pl'), argument, value)).toBe(value);
  });

  it.each([
    ['activityLevel', 'DietPlanner', 'ActivityLevel'],
    ['category', 'Budget', 'ExpenseCategory'],
    ['direction', 'Investments', 'ContributionDirection'],
    ['fundingSource', 'Budget', 'FundingSource'],
    ['gender', 'DietPlanner', 'Gender'],
    ['institution', 'Investments', 'WalletInstitution'],
    ['kind', 'Investments', 'WalletKind'],
    ['status', 'DietPlanner', 'MealEntryStatus'],
    ['visibility', 'Budget', 'AccountVisibility'],
    ['visibility', 'DietPlanner', 'Visibility'],
    ['visibility', 'Investments', 'WalletVisibility'],
  ])('has a text for every %s code of %s', (argument, module, type) => {
    const path = `../../../../Modules/${module}/${module}.Domain/ValueObjects/${type}.cs`;
    const codes = [...(enums[path] ?? '').matchAll(/^ {4}([A-Z]\w*)(?: = \d+)?,?\r?$/gm)].map(
      ([, code]) => code ?? '',
    );
    const keys = i18n.getFixedT('cimode');

    expect(codes.length).toBeGreaterThan(1);
    // `cimode` gives the key, which only a known code has.
    expect(codes.map((code) => argumentValue(keys, argument, code))).toEqual(
      codes.map((code) => `assistant.values.${argument}.${code}`),
    );
    for (const lng of ['en', 'pl'])
      expect(
        codes.filter(
          (code) => !i18n.exists(`assistant.values.${argument}.${code}`, { lng, fallbackLng: [] }),
        ),
      ).toEqual([]);
  });

  it.each(['en', 'pl'])('has a text for every code the catalog lists in %s', (lng) => {
    const listed = (schema: Schema): [string, string][] =>
      Object.entries(schema.properties ?? {})
        .flatMap(([name, value]) => [
          ...(value.enum ?? [])
            .filter((code) => code !== null)
            .map((code): [string, string] => [name, code]),
          ...listed(value),
        ])
        .concat(schema.items ? listed(schema.items) : []);
    const codes = held.flatMap((tool) => listed(tool.inputSchema));
    const keys = i18n.getFixedT('cimode');

    expect(codes).toContainEqual(['weeklySummaryDayOfWeek', 'Wednesday']);
    expect(
      codes.filter(([argument, code]) => {
        const key = `assistant.values.${argument}.${code}`;
        return (
          argumentValue(keys, argument, code) !== key || !i18n.exists(key, { lng, fallbackLng: [] })
        );
      }),
    ).toEqual([]);
  });

  // `direction` is Deposit or Withdrawal, and nothing else on a delete card says which.
  it.each([
    ['en', 'record_contribution', 'Record a deposit or withdrawal'],
    ['en', 'update_contribution', 'Change a deposit or withdrawal'],
    ['en', 'delete_contribution', 'Delete a deposit or withdrawal'],
    ['en', 'list_contributions', 'List deposits and withdrawals'],
    ['pl', 'record_contribution', 'Zapisanie wpłaty lub wypłaty'],
    ['pl', 'update_contribution', 'Zmiana wpłaty lub wypłaty'],
    ['pl', 'delete_contribution', 'Usunięcie wpłaty lub wypłaty'],
    ['pl', 'list_contributions', 'Lista wpłat i wypłat'],
  ])('names both directions of money in %s for %s', (lng, tool, name) => {
    expect(actionName(i18n.getFixedT(lng), tool)).toBe(name);
  });

  it.each(['drop_database', 'constructor', 'a.b:c', ''])(
    'calls the unknown tool "%s" another action',
    (tool) => {
      expect(actionName(i18n.getFixedT('en'), tool)).toBe('Other action');
    },
  );

  it.each(['en', 'pl'])('has a text for every reason the server sends in %s', (lng) => {
    const t = i18n.getFixedT(lng);
    const codes = [
      'invalid',
      'not_found',
      'forbidden',
      'conflict',
      'rule',
      'rejected',
      'not_available',
      'unexpected',
    ];

    const texts = codes.map((code) => failureReason(t, code));

    expect(new Set(texts).size).toBe(codes.length);
    expect(texts.filter((text) => text.startsWith('assistant.'))).toEqual([]);
  });

  it('gives the general reason when none or an unknown one arrives', () => {
    const t = i18n.getFixedT('pl');

    expect(failureReason(t, undefined)).toBe('Coś poszło nie tak.');
    expect(failureReason(t, 'something.new')).toBe('Coś poszło nie tak.');
  });
});
