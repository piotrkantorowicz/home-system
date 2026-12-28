import { formatNumber, setThousandsSeparator } from '@shared/lib/utils';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { usePreferences, usePreferenceEffects, __resetPreferences } from './usePreferences';

const NNBSP = '\u202f';

beforeEach(() => {
  window.localStorage.clear();
  __resetPreferences();
  setThousandsSeparator(NNBSP);
  delete document.documentElement.dataset.palette;
});

afterEach(() => {
  setThousandsSeparator(NNBSP);
});

describe('usePreferences', () => {
  it('returns defaults when nothing is stored', () => {
    const { result } = renderHook(() => usePreferences());
    expect(result.current.prefs.weekStart).toBe('monday');
    expect(result.current.prefs.thinSpaceThousands).toBe(true);
  });

  it('persists a changed value to localStorage', () => {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('weekStart', 'sunday');
    });
    expect(result.current.prefs.weekStart).toBe('sunday');
    const raw = window.localStorage.getItem('home-system-prefs');
    expect(raw).toContain('sunday');
  });

  it('defaults the palette to lime', () => {
    const { result } = renderHook(() => usePreferences());
    expect(result.current.prefs.palette).toBe('lime');
  });

  it('falls back to lime when the stored palette is unknown', () => {
    const { result } = renderHook(() => usePreferences());
    window.localStorage.setItem(
      'home-system-prefs',
      JSON.stringify({ palette: 'neon', weekStart: 'sunday' }),
    );
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'home-system-prefs' }));
    });
    expect(result.current.prefs.palette).toBe('lime');
    expect(result.current.prefs.weekStart).toBe('sunday');
  });

  it('keeps the other saved values when one of them is a setting that no longer exists', () => {
    const { result } = renderHook(() => usePreferences());
    window.localStorage.setItem(
      'home-system-prefs',
      JSON.stringify({ compactDensity: true, weekStart: 'sunday', palette: 'ocean' }),
    );
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'home-system-prefs' }));
    });
    expect(result.current.prefs.weekStart).toBe('sunday');
    expect(result.current.prefs.palette).toBe('ocean');
  });
});

describe('usePreferenceEffects', () => {
  it('switches the thousands separator to a comma when thin-space is off', () => {
    const { result } = renderHook(() => {
      usePreferenceEffects();
      return usePreferences();
    });

    expect(formatNumber(2150)).toBe(`2${NNBSP}150`);

    act(() => {
      result.current.set('thinSpaceThousands', false);
    });

    expect(formatNumber(2150)).toBe('2,150');
  });

  it('applies the palette as data-palette on the root and persists it', () => {
    const { result } = renderHook(() => {
      usePreferenceEffects();
      return usePreferences();
    });

    expect(document.documentElement.dataset.palette).toBe('lime');

    act(() => {
      result.current.set('palette', 'ocean');
    });

    expect(document.documentElement.dataset.palette).toBe('ocean');
    expect(window.localStorage.getItem('home-system-prefs')).toContain('"palette":"ocean"');
  });
});
