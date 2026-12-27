import { adminModule } from '@modules/admin';
import { budgetModule } from '@modules/budget';
import { dietPlannerModule } from '@modules/diet-planner';
import { householdModule } from '@modules/household';
import { investmentsModule } from '@modules/investments';
import { notificationsModule } from '@modules/notifications';
import { PageTitle } from '@shared/components/layout/PageTitle';
import {
  getActiveModule,
  isNavItemActive,
  SETTINGS_HREF,
} from '@shared/components/layout/navModel';
import { initI18n } from '@shared/lib/i18n';
import { getModules, registerModule } from '@shared/lib/module-registry';
import { act, render, waitFor } from '@testing-library/react';
import i18n from 'i18next';
import { isValidElement } from 'react';
import { createMemoryRouter, Navigate, parsePath, RouterProvider } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createRouter } from './router';

import type { NavItem } from '@shared/lib/module-registry';
import type { RouteObject } from 'react-router-dom';

// Not pages: the auth callbacks, the redirect from `/`, and the dev-only component gallery.
const NO_TITLE = ['/callback', '/silent-renew', '/', '/diet-planner/control-kit'];

interface Page {
  path: string;
  route: RouteObject;
}

function pages(routes: readonly RouteObject[], base = ''): Page[] {
  return routes.flatMap((route) => {
    const segment = route.index ? '' : (route.path ?? '');
    const path = segment.startsWith('/') ? segment : segment ? `${base}/${segment}` : base;
    if (route.children) return pages(route.children, path);
    if (isValidElement(route.element) && route.element.type === Navigate) return [];
    return [{ path: path || '/', route }];
  });
}

function titleOf(page: Page): { titleKey: string } | undefined {
  return page.route.handle as { titleKey: string } | undefined;
}

describe('page titles', () => {
  let found: Page[] = [];

  beforeAll(() => {
    [
      householdModule,
      dietPlannerModule,
      budgetModule,
      investmentsModule,
      notificationsModule,
      adminModule,
    ].forEach(registerModule);
    initI18n(getModules());
    found = pages(createRouter().routes).filter((page) => !NO_TITLE.includes(page.path));
  });

  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  it('gives every page a title that exists in English and Polish', () => {
    expect(found.length).toBeGreaterThan(20);
    for (const page of found) {
      const key = titleOf(page)?.titleKey;
      expect(key, page.path).toBeDefined();
      const qualified = key?.includes(':') ? key : `translation:${key ?? ''}`;
      const [ns = '', name = ''] = qualified.split(':');
      for (const lng of ['en', 'pl']) {
        expect(i18n.getResource(lng, ns, name), `${lng} ${page.path}`).toEqual(expect.any(String));
      }
    }
  });

  it('names the page in the browser title and follows a language switch', async () => {
    // index.html already has a static title; the page's own one has to win over it.
    document.head.innerHTML = '<title>HomeSystem</title>';
    const recipes = found.find((page) => page.path === '/diet-planner/recipes');
    const router = createMemoryRouter([
      { path: '/', element: <PageTitle />, handle: recipes?.route.handle },
    ]);
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(document.title).toBe('Recipes · HomeSystem');
    });

    await act(() => i18n.changeLanguage('pl'));

    await waitFor(() => {
      expect(document.title).toBe('Przepisy · HomeSystem');
    });
  });

  it.each(['en', 'pl'])('uses the browser title as the menu name in %s', (lng) => {
    const t = i18n.getFixedT(lng);
    const items = getModules().flatMap((mod) => mod.navItems);
    expect(items.length).toBeGreaterThan(10);
    for (const item of items) {
      const path = parsePath(item.href).pathname;
      const page = found.find((candidate) => candidate.path === path);
      expect(t(item.translationKey), item.href).toBe(
        t(page ? (titleOf(page)?.titleKey ?? '') : ''),
      );
    }
  });

  it('highlights exactly one menu item on every page', () => {
    for (const { path } of found.filter((page) => page.path !== '/*')) {
      const pathname = path.replace(':id', '42');
      const mod = getActiveModule(pathname);
      const navItems: readonly Pick<NavItem, 'href' | 'activePaths'>[] = mod?.navItems ?? [
        { href: SETTINGS_HREF },
      ];
      const active = navItems.filter((item) =>
        isNavItemActive(pathname, {
          href: item.href,
          end: item.href === mod?.basePath,
          activePaths: item.activePaths,
        }),
      );
      expect(active, pathname).toHaveLength(1);
    }
  });

  it.each([
    ['/diet-planner', 'Today'],
    ['/budget', 'Overview'],
    ['/investments', 'Net worth'],
    ['/admin', 'Failed messages'],
    ['/settings/app', 'Settings'],
    ['/diet-planner/profile', 'Diet settings'],
    ['/diet-planner/hydration', 'Water'],
    ['/*', 'Page not found'],
  ])('titles %s as %s', (path, title) => {
    const page = found.find((candidate) => candidate.path === path);
    if (!page) throw new Error(`No page at ${path}`);
    expect(i18n.t(titleOf(page)?.titleKey ?? '')).toBe(title);
  });
});
