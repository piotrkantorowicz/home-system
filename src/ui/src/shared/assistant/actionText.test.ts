import { initI18n } from '@shared/lib/i18n';
import i18n from 'i18next';

import { actionName, argumentLabel, failureReason } from './actionText';

interface Schema {
  properties?: Record<string, Schema>;
  items?: Schema;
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

  // `direction` is Deposit or Withdrawal, and nothing else on a delete card says which.
  it.each([
    ['en', 'record_contribution', 'Record a deposit or withdrawal'],
    ['en', 'delete_contribution', 'Delete a deposit or withdrawal'],
    ['en', 'list_contributions', 'List deposits and withdrawals'],
    ['pl', 'record_contribution', 'Zapisanie wpłaty lub wypłaty'],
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
