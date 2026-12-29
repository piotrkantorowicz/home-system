import * as format from '@shared/lib/format';
import { createInstance } from 'i18next';
import { describe, expect, it } from 'vitest';

import en from '../locales/en.json';
import pl from '../locales/pl.json';

import { importIssueText } from './importIssueText';

import type { ImportIssue } from './importIssueText';

const i18n = createInstance();
void i18n.init({
  lng: 'en',
  initAsync: false,
  resources: { en: { translation: en }, pl: { translation: pl } },
  interpolation: { escapeValue: false },
});

function textIn(lang: 'en' | 'pl', code: string, values: ImportIssue['values'] = {}) {
  const prefs = { lang, thinSpaceThousands: false };
  return importIssueText(
    { code, values, message: 'The text of the server.' },
    i18n.getFixedT(lang),
    {
      date: (day) => format.formatDate(day, lang),
      number: (value, decimals) => format.formatNumber(value, prefs, decimals),
      unit: (unit) => format.unitLabel(unit, 2, lang),
    },
  );
}

const day = '2026-12-22';
const oats = { name: 'Oats' };
const line = { name: 'Oats', recipe: 'Porridge' };

describe('importIssueText', () => {
  it.each<[string, ImportIssue['values'], string, string]>([
    ['ProductNameMissing', {}, 'Product name is required.', 'Produkt musi mieć nazwę.'],
    [
      'ProductNameTooLong',
      { max: 200 },
      'Product name must not exceed 200 characters.',
      'Nazwa produktu może mieć najwyżej 200 znaków.',
    ],
    [
      'ProductValueNegative',
      { ...oats, value: -1.5, fields: ['fatPer100g'] },
      '“Oats” has a negative value for fat per 100 g (−1.5).',
      'Produkt „Oats” ma ujemną wartość w polu „tłuszcz na 100 g” (−1,5).',
    ],
    [
      'ProductValueTooHigh',
      { ...oats, value: 900.4, max: 900, fields: ['caloriesPer100g'] },
      '“Oats” has 900.4 for calories per 100 g; at most 900 is allowed.',
      'Produkt „Oats” ma w polu „kalorie na 100 g” wartość 900,4, a największa dozwolona to 900.',
    ],
    [
      'ProductValueNotPositive',
      { ...oats, fields: ['densityGramsPerMl'] },
      '“Oats” needs a value above zero for density.',
      'Produkt „Oats” musi mieć w polu „gęstość” wartość większą od zera.',
    ],
    [
      'ProductUnitUnsupported',
      { ...oats, unit: 'Handful' },
      'Unit “Handful” of “Oats” is not supported.',
      'Jednostka „Handful” produktu „Oats” nie jest obsługiwana.',
    ],
    [
      'ProductPieceWeightMissing',
      oats,
      '“Oats” is measured in pieces but has no weight per piece.',
      'Produkt „Oats” jest liczony w sztukach, ale nie ma wagi jednej sztuki.',
    ],
    [
      'ProductRepeated',
      oats,
      'Product “Oats” appears more than once. The last definition will be used.',
      'Produkt „Oats” występuje więcej niż raz. Zostanie użyta ostatnia definicja.',
    ],
    [
      'ProductNotFound',
      oats,
      'Product “Oats” is neither in the file nor among your products.',
      'Produktu „Oats” nie ma ani w pliku, ani wśród twoich produktów.',
    ],
    [
      'ProductAmbiguous',
      { ...oats, value: 2 },
      'You have 2 products called “Oats”; the oldest will be used.',
      'Liczba twoich produktów o nazwie „Oats”: 2. Zostanie użyty najstarszy.',
    ],
    [
      'ProductReusedUnchanged',
      { ...oats, fields: ['caloriesPer100g', 'unit'] },
      'You already have product “Oats” with other values (calories per 100 g, unit); it will be used unchanged.',
      'Masz już produkt „Oats” z innymi danymi (kalorie na 100 g, jednostka). Zostanie użyty bez zmian.',
    ],
    ['RecipeNameMissing', {}, 'Recipe name is required.', 'Przepis musi mieć nazwę.'],
    [
      'RecipeNameTooLong',
      { max: 200 },
      'Recipe name must not exceed 200 characters.',
      'Nazwa przepisu może mieć najwyżej 200 znaków.',
    ],
    [
      'RecipeServingsNotPositive',
      { name: 'Porridge' },
      'Servings of “Porridge” must be positive.',
      'Liczba porcji w przepisie „Porridge” musi być większa od zera.',
    ],
    [
      'RecipeServingsTooHigh',
      { name: 'Porridge', max: 1000 },
      'Servings of “Porridge” must not exceed 1,000.',
      'Liczba porcji w przepisie „Porridge” nie może przekraczać 1\u202f000.',
    ],
    [
      'RecipePrepTimeNegative',
      { name: 'Porridge' },
      'Preparation time of “Porridge” must not be negative.',
      'Czas przygotowania przepisu „Porridge” nie może być ujemny.',
    ],
    [
      'RecipeWithoutIngredients',
      { name: 'Porridge' },
      'Recipe “Porridge” has no ingredients.',
      'Przepis „Porridge” nie ma składników.',
    ],
    [
      'RecipeRepeated',
      { name: 'Porridge' },
      'Recipe “Porridge” appears more than once. The last definition will be used.',
      'Przepis „Porridge” występuje więcej niż raz. Zostanie użyta ostatnia definicja.',
    ],
    [
      'RecipeNotFound',
      { name: 'Porridge' },
      'Recipe “Porridge” is neither in the file nor among your recipes.',
      'Przepisu „Porridge” nie ma ani w pliku, ani wśród twoich przepisów.',
    ],
    [
      'RecipeAmbiguous',
      { name: 'Porridge', value: 3 },
      'You have 3 recipes called “Porridge”; the oldest will be used.',
      'Liczba twoich przepisów o nazwie „Porridge”: 3. Zostanie użyty najstarszy.',
    ],
    [
      'RecipeReusedUnchanged',
      { name: 'Porridge', fields: ['servings', 'ingredients'] },
      'You already have recipe “Porridge” with other values (servings, ingredients); it will be used unchanged.',
      'Masz już przepis „Porridge” z innymi danymi (porcje, składniki). Zostanie użyty bez zmian.',
    ],
    [
      'IngredientNameMissing',
      { recipe: 'Porridge', position: 1 },
      'Ingredient 1 of recipe “Porridge” has no product name.',
      'Składnik nr 1 w przepisie „Porridge” nie ma nazwy produktu.',
    ],
    [
      'IngredientAmountAssumed',
      { ...line, value: 100 },
      'Amount of “Oats” in “Porridge” is missing; 100 will be assumed.',
      'Brakuje ilości produktu „Oats” w przepisie „Porridge”. Zostanie przyjęte 100.',
    ],
    [
      'IngredientAmountNotPositive',
      line,
      'Amount of “Oats” in “Porridge” must be positive.',
      'Ilość produktu „Oats” w przepisie „Porridge” musi być większa od zera.',
    ],
    [
      'IngredientAmountTooHigh',
      { ...line, unit: 'piece', max: 1000 },
      'Amount of “Oats” in “Porridge” is above the limit of 1,000 pcs for one ingredient.',
      'Ilość produktu „Oats” w przepisie „Porridge” przekracza 1\u202f000 szt., czyli limit dla jednego składnika.',
    ],
    [
      'IngredientUnitMissing',
      line,
      'Unit of “Oats” in “Porridge” is missing.',
      'Brakuje jednostki produktu „Oats” w przepisie „Porridge”.',
    ],
    [
      'IngredientUnitUnsupported',
      { ...line, unit: 'szklanka' },
      'Unit “szklanka” of “Oats” in “Porridge” is not supported.',
      'Jednostka „szklanka” produktu „Oats” w przepisie „Porridge” nie jest obsługiwana.',
    ],
    [
      'IngredientRepeated',
      line,
      'Recipe “Porridge” lists “Oats” more than once.',
      'Przepis „Porridge” zawiera produkt „Oats” więcej niż raz.',
    ],
    [
      'ScheduleCreated',
      { slots: ['Breakfast', 'Lunch'] },
      'You have no meal schedule yet; a default one (Breakfast, Lunch) will be created.',
      'Nie masz jeszcze pór posiłków. Zostaną utworzone domyślne (Breakfast, Lunch).',
    ],
    [
      'ScheduleFull',
      { max: 8, slots: ['Other'] },
      'You already have 8 meal slots, so “Other” cannot be added for unknown meal types.',
      'Masz już najwyższą liczbę slotów posiłków (8), więc nie można dodać slotu „Other” na nieznane typy posiłków.',
    ],
    [
      'DateInvalid',
      { name: '2026-1-5' },
      '“2026-1-5” is not a valid date (expected YYYY-MM-DD).',
      '„2026-1-5” nie jest poprawną datą (oczekiwany format: RRRR-MM-DD).',
    ],
    [
      'DateInvalid',
      {},
      '“” is not a valid date (expected YYYY-MM-DD).',
      '„” nie jest poprawną datą (oczekiwany format: RRRR-MM-DD).',
    ],
    [
      'MealServingsNotPositive',
      { date: day },
      'Servings of the meal on 22 Dec 2026 must be positive.',
      'Liczba porcji posiłku w dniu 22 gru 2026 musi być większa od zera.',
    ],
    [
      'MealServingsTooHigh',
      { date: day, max: 50 },
      'Servings of the meal on 22 Dec 2026 must not exceed 50.',
      'Liczba porcji posiłku w dniu 22 gru 2026 nie może przekraczać 50.',
    ],
    [
      'MealTypeMovedToOther',
      { name: 'brunch', date: day, slots: ['Other'] },
      'Meal type “brunch” on 22 Dec 2026 does not match any of your meal slots; the meal will be placed in “Other”.',
      'Typ posiłku „brunch” w dniu 22 gru 2026 nie pasuje do żadnego z twoich slotów. Posiłek trafi do slotu „Other”.',
    ],
    [
      'MealTypeMovedToOther',
      { name: null, date: day, slots: ['Other'] },
      'Meal type “” on 22 Dec 2026 does not match any of your meal slots; the meal will be placed in “Other”.',
      'Typ posiłku „” w dniu 22 gru 2026 nie pasuje do żadnego z twoich slotów. Posiłek trafi do slotu „Other”.',
    ],
    [
      'MealRecipeMissing',
      { date: day, position: 4 },
      'Meal 4 on 22 Dec 2026 has no recipe name.',
      'Posiłek nr 4 w dniu 22 gru 2026 nie ma nazwy przepisu.',
    ],
    [
      'SlotOccupiedAddsMeal',
      { name: 'Lunch', date: day },
      'Lunch on 22 Dec 2026 already has a planned meal; the imported meal will be added alongside it.',
      'Lunch w dniu 22 gru 2026 ma już zaplanowany posiłek. Importowany zostanie dodany obok niego.',
    ],
  ])('writes %s in both languages', (code, values, english, polish) => {
    expect(textIn('en', code, values)).toBe(english);
    expect(textIn('pl', code, values)).toBe(polish);
  });

  it.each<[string, string, ImportIssue['values']]>([
    ['a code it does not know', 'BrandNew', { name: 'Oats' }],
    ['a finding without a code', '', {}],
    ['the name of an object member', 'toString', {}],
    ['a value that is missing', 'SlotOccupiedAddsMeal', { name: 'Lunch', date: null }],
    ['a field it does not know', 'ProductReusedUnchanged', { name: 'Oats', fields: ['salt'] }],
  ])('shows the text of the server for %s', (_, code, values) => {
    expect(textIn('pl', code, values)).toBe('The text of the server.');
  });

  it('reads numbers that arrive as text', () => {
    expect(textIn('pl', 'RecipeServingsTooHigh', { name: 'Zupa', max: '1000' })).toBe(
      'Liczba porcji w przepisie „Zupa” nie może przekraczać 1\u202f000.',
    );
  });
});
