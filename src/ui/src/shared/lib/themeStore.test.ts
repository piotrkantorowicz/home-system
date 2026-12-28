import { getTheme, subscribeTheme } from './themeStore';

afterEach(() => {
  localStorage.clear();
});

describe('a theme changed in another tab', () => {
  it('is announced to this one', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTheme(listener);
    localStorage.setItem('home-system-theme', 'dark');

    window.dispatchEvent(new StorageEvent('storage', { key: 'home-system-theme' }));

    expect(listener).toHaveBeenCalledOnce();
    expect(getTheme()).toBe('dark');
    unsubscribe();
  });
});
