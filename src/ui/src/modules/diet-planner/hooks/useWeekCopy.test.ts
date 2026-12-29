import { act, renderHook } from '@testing-library/react';

import { createWrapper } from '../../../test/utils/queryWrapper';

import { useWeekCopy } from './useWeekCopy';

import type { WeekCopyMeal } from '../utils/copyMeals';

const signedIn = vi.hoisted(() => ({ subject: 'user-a' }));
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ user: { profile: { sub: signedIn.subject } } }),
}));

const DAY = 24 * 60 * 60 * 1000;
const soup: WeekCopyMeal = {
  id: 'meal-1',
  date: '2026-05-08',
  mealSlotId: 'slot-1',
  slotName: 'Lunch',
  recipeId: 'recipe-1',
  recipeName: 'Tomato soup',
  copied: false,
};

const open = (week = '2026-05-04', personId?: string) =>
  renderHook(() => useWeekCopy(week, personId), { wrapper: createWrapper() });
const meals = (hook: ReturnType<typeof open>) => hook.result.current[0];
const keep = (hook: ReturnType<typeof open>, next: WeekCopyMeal[]) => {
  act(() => {
    hook.result.current[1](next);
  });
};

describe('useWeekCopy', () => {
  beforeEach(() => {
    window.localStorage.clear();
    signedIn.subject = 'user-a';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('keeps the meals per week, person and user', () => {
    keep(open(), [soup]);

    expect(meals(open())).toEqual([soup]);
    expect(meals(open('2026-05-11'))).toEqual([]);
    expect(meals(open('2026-05-04', 'person-2'))).toEqual([]);
    signedIn.subject = 'user-b';
    expect(meals(open())).toEqual([]);
  });

  it.each([[[]], [[{ ...soup, copied: true }]]])(
    'leaves nothing in the browser when no meal is missing (%j)',
    (next) => {
      const hook = open();
      keep(hook, [soup]);
      keep(hook, next);

      expect(window.localStorage).toHaveLength(0);
      expect(meals(hook)).toEqual([]);
    },
  );

  it('removes the lists of every user after 30 days, and nothing else', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    keep(open(), [soup]);
    window.localStorage.setItem('other', 'stays');
    signedIn.subject = 'user-b';

    vi.setSystemTime(Date.now() + 29 * DAY);
    keep(open('2026-06-01'), [soup]);
    open();
    expect(window.localStorage).toHaveLength(3);

    vi.setSystemTime(Date.now() + 2 * DAY);
    expect(meals(open('2026-06-01'))).toEqual([soup]);
    expect(window.localStorage).toHaveLength(2);
    expect(window.localStorage.getItem('other')).toBe('stays');
  });

  it('follows a list that is closed in another tab', () => {
    const hook = open();
    keep(hook, [soup]);

    act(() => {
      window.localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage'));
    });

    expect(meals(hook)).toEqual([]);
  });

  it.each([
    '{',
    'null',
    '{"savedAt":1}',
    '[]',
    // In the future, so that they are not removed for their age.
    '{"savedAt":99999999999999,"meals":[null]}',
    '{"savedAt":99999999999999,"meals":[{"id":"meal-1"}]}',
  ])('ignores and removes a broken list: %s', (raw) => {
    keep(open(), [soup]);
    const key = window.localStorage.key(0) ?? '';
    window.localStorage.setItem(key, raw);

    expect(meals(open())).toEqual([]);
    expect(window.localStorage).toHaveLength(0);
  });

  it('keeps the meals until the reload when the storage is full or blocked', () => {
    const refuse = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuse);
    const hook = open();
    keep(hook, [soup]);

    expect(meals(open())).toEqual([soup]);
    keep(hook, []);
    expect(meals(open())).toEqual([]);
  });
});
