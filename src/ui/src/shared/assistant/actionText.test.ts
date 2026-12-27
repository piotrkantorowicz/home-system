import { initI18n } from '@shared/lib/i18n';
import i18n from 'i18next';

import { actionName, failureReason } from './actionText';

// The catalog `tools/list` serves; a backend test fails when it and these files differ.
const catalogs = import.meta.glob<{ name: string }[]>(
  '../../../../Modules/*/*.IntegrationTests/Mcp/tool-schemas.json',
  { eager: true, import: 'default' },
);
const toolProjects = import.meta.glob('../../../../Modules/*/*.Mcp/*.csproj', { query: '?raw' });
const tools = Object.values(catalogs).flatMap((catalog) => catalog.map((tool) => tool.name));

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
