import { GatedNavLink } from '@shared/components/layout/GatedNavLink';
import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { registerModule } from '@shared/lib/module-registry';
import { QueryClient, useQuery } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { HouseholdProvider } from '../components/HouseholdProvider';
import { HouseholdRequired } from '../components/HouseholdRequired';
import { householdModule } from '../index';

import HouseholdPage from './HouseholdPage';

import type { Household } from '../types';

import { server } from '@/test/mocks/server';
import { clickAsSafari } from '@/test/utils/clickAsSafari';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'owner' } } }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn(),
  redirectToLogin: vi.fn(),
}));

const BASE = 'http://localhost:5050';
const fixture: Household = {
  id: 'home-1',
  name: 'Our home',
  myRole: 'Owner',
  members: [
    {
      personId: 'owner',
      displayName: 'Alex',
      role: 'Owner',
      isManaged: false,
      nickname: null,
      avatarUrl: null,
      pendingEmail: null,
      awaitsAcceptance: false,
    },
    {
      personId: 'child',
      displayName: 'Sam',
      role: 'Child',
      isManaged: true,
      nickname: null,
      avatarUrl: null,
      pendingEmail: null,
      awaitsAcceptance: false,
    },
  ],
};
let household: Household | null;

interface RenderOptions {
  client?: QueryClient;
  other?: Promise<string>;
}

/** A query of another module, which a household change waits for before it settles. */
function OtherQuery({ load }: { load: Promise<string> }) {
  useQuery({ queryKey: ['other'], queryFn: () => load });
  return null;
}

function renderPage(path = '/household', { client, other }: RenderOptions = {}) {
  const Wrapper = createWrapper(client);
  return render(
    <Wrapper>
      {other && <OtherQuery load={other} />}
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <HouseholdProvider>
            <HouseholdRequired>
              <Routes>
                <Route path="/household" element={<HouseholdPage />} />
                <Route path="/diet-planner" element={<p>Diet planner</p>} />
              </Routes>
            </HouseholdRequired>
          </HouseholdProvider>
        </MemoryRouter>
      </ToastProvider>
    </Wrapper>,
  );
}

beforeEach(() => {
  localStorage.clear();
  initI18n([householdModule]);
  household = structuredClone(fixture);
  server.use(
    http.get(`${BASE}/api/households/me`, () =>
      household ? HttpResponse.json(household) : new HttpResponse(null, { status: 404 }),
    ),
    http.post(`${BASE}/api/persons/me/sync`, () => HttpResponse.json({ personId: 'owner' })),
    http.get(`${BASE}/api/households/home-1/invitations`, () => HttpResponse.json([])),
    http.get(`${BASE}/api/households/invitations/mine`, () => HttpResponse.json([])),
    http.get(`${BASE}/api/persons/me/takeover-requests`, () => HttpResponse.json([])),
  );
});

describe('Household UI', () => {
  it('suggests a name and creates a home only after explicit submission', async () => {
    household = null;
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/households`, async ({ request }) => {
        create(await request.json());
        household = structuredClone(fixture);
        return new HttpResponse(null, { status: 201 });
      }),
    );
    renderPage('/diet-planner');
    await screen.findByRole('heading', { name: 'Give your home a name' });
    expect(screen.getByLabelText('Household name')).toHaveValue('My home');
    expect(create).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText('Household name'));
    await userEvent.type(screen.getByLabelText('Household name'), 'Our home');
    await userEvent.click(screen.getByRole('button', { name: 'Get started' }));
    await screen.findByRole('heading', { name: 'Household', level: 1 });
    expect(create).toHaveBeenCalledWith({ name: 'Our home' });
  });

  it('blocks feature routes on lookup failure and allows retry', async () => {
    server.use(
      http.get(`${BASE}/api/households/me`, () => new HttpResponse(null, { status: 500 })),
    );
    renderPage('/diet-planner');
    expect(screen.queryByText('Diet planner')).not.toBeInTheDocument();
    await screen.findByRole('alert');
    server.use(http.get(`${BASE}/api/households/me`, () => HttpResponse.json(fixture)));
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Diet planner')).toBeInTheDocument();
  });

  it('creates the default home without requiring name edits and offers no skip', async () => {
    household = null;
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/households`, async ({ request }) => {
        create(await request.json());
        household = { ...fixture, name: 'My home', members: fixture.members.slice(0, 1) };
        return new HttpResponse(null, { status: 201 });
      }),
    );
    renderPage();
    await screen.findByRole('heading', { name: 'Give your home a name' });
    expect(
      screen.queryByRole('link', { name: 'Continue to Diet Planner' }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Get started' }));
    await screen.findByRole('heading', { name: 'Your home is ready' });
    expect(create).toHaveBeenCalledWith({ name: 'My home' });
    await userEvent.click(screen.getByRole('link', { name: 'Continue to Diet Planner' }));
    expect(await screen.findByText('Diet planner')).toBeInTheDocument();
  });

  it('makes adding people optional for a single-member household', async () => {
    household = { ...fixture, members: fixture.members.slice(0, 1) };
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Your home is ready' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add someone' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Continue to Diet Planner' }));
    expect(screen.getByText('Diet planner')).toBeInTheDocument();
  });

  describe('focus after the "Add someone" card', () => {
    beforeEach(() => {
      household = { ...structuredClone(fixture), members: fixture.members.slice(0, 1) };
      server.use(
        http.post(`${BASE}/api/households/home-1/managed-members`, () => {
          household = structuredClone(fixture);
          return new HttpResponse(null, { status: 201 });
        }),
        http.post(
          `${BASE}/api/households/home-1/invitations`,
          () => new HttpResponse(null, { status: 201 }),
        ),
      );
    });

    it('goes to "Add person" when the first person takes the card away', async () => {
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Add someone' }));
      await userEvent.click(screen.getByRole('tab', { name: 'Managed member' }));
      await userEvent.type(screen.getByLabelText('Display name'), 'Sam');
      await userEvent.click(screen.getByRole('button', { name: 'Add member' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: 'Add someone' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add person' })).toHaveFocus();
    });

    it('goes to "Add person" also when the click did not focus the card\'s button', async () => {
      renderPage();
      clickAsSafari(await screen.findByRole('button', { name: 'Add someone' }));
      await userEvent.click(screen.getByRole('tab', { name: 'Managed member' }));
      await userEvent.type(screen.getByLabelText('Display name'), 'Sam');
      await userEvent.click(screen.getByRole('button', { name: 'Add member' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.queryByRole('button', { name: 'Add someone' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add person' })).toHaveFocus();
    });

    it('goes back to the card when the dialog is cancelled', async () => {
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Add someone' }));
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.getByRole('button', { name: 'Add someone' })).toHaveFocus();
    });

    it('goes back to the card after an invitation, which leaves it in place', async () => {
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Add someone' }));
      await userEvent.type(screen.getByLabelText('Email address'), 'sam@example.com');
      await userEvent.click(screen.getByRole('button', { name: 'Invite by email' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: 'Add someone' })).toHaveFocus();
    });
  });

  it('does not join a household just because sync completed', async () => {
    household = null;
    server.use(
      http.post(`${BASE}/api/persons/me/sync`, async () => {
        await delay(40);
        return HttpResponse.json({ personId: 'person-123' });
      }),
    );
    renderPage('/diet-planner');
    expect(screen.queryByText('Diet planner')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Get started' })).not.toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Give your home a name' }),
    ).toBeInTheDocument();
  });

  it('leads from setup to the language and appearance settings', async () => {
    household = null;
    renderPage();
    expect(await screen.findByRole('link', { name: 'Language and appearance' })).toHaveAttribute(
      'href',
      '/settings/app',
    );
  });

  it('lets a person without a home open Settings, and nothing else', async () => {
    household = null;
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <MemoryRouter initialEntries={['/household']}>
          <HouseholdProvider>
            <GatedNavLink href="/settings/app" end={false} className={() => ''}>
              Settings
            </GatedNavLink>
            <GatedNavLink href="/diet-planner" end={false} className={() => ''}>
              Diet
            </GatedNavLink>
          </HouseholdProvider>
        </MemoryRouter>
      </Wrapper>,
    );
    await waitFor(() => {
      expect(screen.getByText('Diet')).toHaveAttribute('title', 'Create your home first');
    });
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Diet' })).not.toBeInTheDocument();
  });

  it('keeps setup visible after a failed creation', async () => {
    household = null;
    server.use(http.post(`${BASE}/api/households`, () => new HttpResponse(null, { status: 500 })));
    renderPage('/diet-planner');
    await userEvent.click(await screen.findByRole('button', { name: 'Get started' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save this change');
    expect(screen.getByLabelText('Household name')).toHaveValue('My home');
    expect(screen.queryByText('Diet planner')).not.toBeInTheDocument();
  });

  it('does not mistake server errors for onboarding', async () => {
    server.use(
      http.get(`${BASE}/api/households/me`, () => new HttpResponse(null, { status: 500 })),
    );
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your household');
    expect(screen.queryByRole('button', { name: 'Get started' })).not.toBeInTheDocument();
  });

  it('protects the last owner while allowing changes to other members', async () => {
    const change = vi.fn();
    server.use(
      http.put(`${BASE}/api/households/home-1/members/child/role`, async ({ request }) => {
        change(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    expect(await screen.findByLabelText('Role for Alex')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Actions for Alex' })).toBeDisabled();
    // The reason is stated once, beside the disabled Leave action.
    expect(screen.getAllByText(/You're the only owner/)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Leave household' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Role for Sam'), 'Guest');
    await waitFor(() => {
      expect(change).toHaveBeenCalledWith({ role: 'Guest' });
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Sam: role changed to Guest.')).toBeInTheDocument();
  });

  it('shows initials, marks the caller and explains managed people and roles', async () => {
    renderPage();
    const people = (await screen.findByRole('heading', { name: 'People' })).closest('div');
    expect(await within(people ?? document.body).findByText('(you)')).toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('S')).toBeInTheDocument();
    expect(screen.getByText(/Managed profile · doesn't sign in/)).toBeInTheDocument();
    expect(screen.getByText(/Owners manage the household/)).toBeInTheDocument();
  });

  it('keeps Save disabled until the household name actually changes', async () => {
    renderPage();
    const name = await screen.findByLabelText('Household name');
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();

    await userEvent.type(name, ' 2');
    expect(save).toBeEnabled();

    await userEvent.type(name, '{Backspace}{Backspace}');
    expect(save).toBeDisabled();
    await userEvent.type(name, '   ');
    expect(save).toBeDisabled();
  });

  it('offers Leave to everyone and Delete only to owners, each with its own explanation', async () => {
    household = {
      ...fixture,
      members: [...fixture.members, { ...fixture.members[0], personId: 'o2' } as never],
    };
    renderPage();
    expect(await screen.findByRole('button', { name: 'Leave household' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete household' })).toBeInTheDocument();
    expect(
      screen.getByText(/keeps their own recipes.*nobody can open the budget again/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/You're the only owner/)).not.toBeInTheDocument();
  });

  it('says that deleting loses the plans of managed profiles, before and in the dialog', async () => {
    renderPage();
    const lost = /plans and logs of managed profiles will no longer be available to anyone/;
    expect(await screen.findByText(lost)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete household' }));
    expect(within(screen.getByRole('dialog')).getByText(lost)).toBeInTheDocument();
  });

  it.each([
    {
      isManaged: true,
      warning: /meal plan and logs, and any personal budget envelopes, will no longer be available/,
    },
    { isManaged: false, warning: /will lose access to the household's shared resources/ },
  ])('explains removing a member (managed: $isManaged)', async ({ isManaged, warning }) => {
    household = {
      ...fixture,
      members: [fixture.members[0], { ...fixture.members[1], isManaged }] as Household['members'],
    };
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Sam' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove Sam' }));
    expect(await screen.findByText(warning)).toBeInTheDocument();
  });

  it.each([
    ['en', 'Actions for Sam', 'Rename Sam', 'Display name', 'Save', 'Name saved.'],
    ['pl', 'Działania dla Sam', 'Zmień imię: Sam', 'Imię lub nazwa', 'Zapisz', 'Zapisano imię.'],
  ])(
    'lets an owner rename a managed member in %s',
    async (language, actions, rename, label, saveName, saved) => {
      initI18n([householdModule]);
      await i18n.changeLanguage(language);
      const put = vi.fn();
      server.use(
        http.put(`${BASE}/api/households/home-1/members/child/name`, async ({ request }) => {
          put(await request.json());
          household = {
            ...fixture,
            members: fixture.members.map((m) =>
              m.personId === 'child' ? { ...m, displayName: 'Samuel' } : m,
            ),
          };
          return new HttpResponse(null, { status: 204 });
        }),
      );
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: actions }));
      await userEvent.click(await screen.findByRole('menuitem', { name: rename }));
      const dialog = within(screen.getByRole('dialog', { name: rename }));
      const name = dialog.getByLabelText(label);
      const save = dialog.getByRole('button', { name: saveName });
      expect(name).toHaveValue('Sam');
      expect(save).toBeDisabled();
      await userEvent.type(name, 'uel ');
      await userEvent.click(save);
      expect(await screen.findByText(saved)).toBeInTheDocument();
      expect(put).toHaveBeenCalledExactlyOnceWith({ displayName: 'Samuel' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(await screen.findByText('Samuel')).toBeInTheDocument();
      await i18n.changeLanguage('en');
    },
  );

  it('keeps the rename dialog open with the reason when saving fails', async () => {
    server.use(
      http.put(`${BASE}/api/households/home-1/members/child/name`, () =>
        HttpResponse.json({ code: 'household.member_not_found' }, { status: 422 }),
      ),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Sam' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename Sam' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Rename Sam' }));
    await userEvent.type(dialog.getByLabelText('Display name'), 'uel');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(await dialog.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('does not offer to rename a member who has a login', async () => {
    household = {
      ...fixture,
      members: [
        fixture.members[0],
        { ...fixture.members[1], isManaged: false },
      ] as Household['members'],
    };
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Sam' }));
    expect(await screen.findByRole('menuitem', { name: 'Remove Sam' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Rename Sam' })).not.toBeInTheDocument();
  });

  it('offers an adult only Rename for a managed member, and no menu for an account', async () => {
    household = { ...fixture, myRole: 'Adult' };
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Sam' }));
    expect(await screen.findByRole('menuitem', { name: 'Rename Sam' })).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem')).toHaveLength(1);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'Actions for Alex' })).not.toBeInTheDocument();
  });

  describe('an own account for a managed member', () => {
    const CONVERT = `${BASE}/api/households/home-1/members/child/convert-to-account`;

    const withPendingEmail = (pendingEmail: string | null): Household => ({
      ...fixture,
      members: fixture.members.map((m) => (m.personId === 'child' ? { ...m, pendingEmail } : m)),
    });

    async function openDialog(actions = 'Actions for Sam', item = 'Give their own account: Sam') {
      await userEvent.click(await screen.findByRole('button', { name: actions }));
      await userEvent.click(await screen.findByRole('menuitem', { name: item }));
      return within(screen.getByRole('dialog', { name: item }));
    }

    it.each([
      [
        'en',
        ['Actions for Sam', 'Give their own account: Sam', 'Email address', 'Save'],
        /No email is sent/,
        'Address saved. The list shows what this person has to do next.',
        'Managed profile · waiting for the first sign-in with sam@example.com',
      ],
      [
        'pl',
        ['Działania dla Sam', 'Przypisz własne konto: Sam', 'Adres e-mail', 'Zapisz'],
        /Nie wysyłamy wiadomości e-mail/,
        'Zapisano adres. Lista pokazuje, co ta osoba ma teraz zrobić.',
        'Profil zarządzany · czeka na pierwsze logowanie: sam@example.com',
      ],
    ] as const)(
      'is prepared by an owner in %s',
      async (language, [actions, item, label, saveName], hint, saved, waiting) => {
        await i18n.changeLanguage(language);
        const post = vi.fn();
        server.use(
          http.post(CONVERT, async ({ request }) => {
            post(await request.json());
            household = withPendingEmail('sam@example.com');
            return new HttpResponse(null, { status: 204 });
          }),
        );
        renderPage();
        const dialog = await openDialog(actions, item);
        expect(dialog.getByText(hint)).toBeInTheDocument();

        await userEvent.type(dialog.getByLabelText(label), 'sam@example.com');
        await userEvent.click(dialog.getByRole('button', { name: saveName }));

        expect(await screen.findByText(saved)).toBeInTheDocument();
        expect(post).toHaveBeenCalledExactlyOnceWith({ email: 'sam@example.com' });
        expect(await screen.findByText(waiting)).toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        await i18n.changeLanguage('en');
      },
    );

    it.each([
      [
        'household.email_in_use',
        'Somebody else already uses this email address. Enter another one.',
      ],
      ['household.already_has_account', 'This person already signs in with their own account.'],
      ['household.account_cannot_take_over', /invite this person by email instead/],
    ])('keeps the dialog open with the reason for %s', async (code, reason) => {
      server.use(http.post(CONVERT, () => HttpResponse.json({ code }, { status: 422 })));
      renderPage();
      const dialog = await openDialog();
      await userEvent.type(dialog.getByLabelText('Email address'), 'alex@example.com');

      await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

      expect(await dialog.findByRole('alert')).toHaveTextContent(reason);
      expect(dialog.getByLabelText('Email address')).toHaveValue('alex@example.com');
    });

    it('asks for a valid address before it sends anything', async () => {
      const post = vi.fn();
      server.use(
        http.post(CONVERT, () => {
          post();
          return new HttpResponse(null, { status: 204 });
        }),
      );
      renderPage();
      const dialog = await openDialog();
      await userEvent.type(dialog.getByLabelText('Email address'), 'sam');

      await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

      expect(await dialog.findByText('Enter a valid email address.')).toBeInTheDocument();
      expect(dialog.getByLabelText('Email address')).toHaveAccessibleDescription(
        'Enter a valid email address.',
      );
      expect(post).not.toHaveBeenCalled();
    });

    it('lets an owner correct the address until the first sign-in', async () => {
      household = withPendingEmail('sma@example.com');
      const post = vi.fn();
      server.use(
        http.post(CONVERT, async ({ request }) => {
          post(await request.json());
          household = withPendingEmail('sam@example.com');
          return new HttpResponse(null, { status: 204 });
        }),
      );
      renderPage();
      const dialog = await openDialog();
      const email = dialog.getByLabelText('Email address');
      expect(email).toHaveValue('sma@example.com');
      expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();

      await userEvent.clear(email);
      await userEvent.type(email, 'sam@example.com');

      await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText(/first sign-in with sam@example\.com/)).toBeInTheDocument();
      expect(post).toHaveBeenCalledExactlyOnceWith({ email: 'sam@example.com' });
    });

    it.each([
      ['en', 'Managed profile · waiting for sam@example.com to sign in and accept'],
      ['pl', 'Profil zarządzany · czeka, aż sam@example.com zaloguje się i zaakceptuje'],
    ])('says in %s that an existing account has to accept', async (language, waiting) => {
      await i18n.changeLanguage(language);
      household = withPendingEmail('sam@example.com');
      household.members = household.members.map((m) => ({
        ...m,
        awaitsAcceptance: m.personId === 'child',
      }));
      renderPage();
      expect(await screen.findByText(waiting)).toBeInTheDocument();
      await i18n.changeLanguage('en');
    });

    it('is not offered for a member who has a login', async () => {
      household = {
        ...fixture,
        members: fixture.members.map((m) => ({ ...m, isManaged: false })),
      };
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Actions for Sam' }));
      expect(await screen.findByRole('menuitem', { name: 'Remove Sam' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: /own account/ })).not.toBeInTheDocument();
    });
  });

  it.each(['Child', 'Guest'])('offers no member menu to %s members', async (role) => {
    household = { ...fixture, myRole: role };
    renderPage();
    await screen.findByRole('button', { name: 'Leave household' });
    expect(screen.queryByRole('button', { name: /^Actions for / })).not.toBeInTheDocument();
  });

  it.each(['Adult', 'Child', 'Guest'])('hides owner controls from %s members', async (role) => {
    household = { ...fixture, myRole: role };
    renderPage();
    await screen.findByRole('button', { name: 'Leave household' });
    expect(screen.queryByLabelText('Role for Sam')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete household' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leave household' })).toBeEnabled();
  });

  it.each(['Child', 'Guest'])('offers no way to add a person to %s members', async (role) => {
    household = { ...fixture, myRole: role };
    renderPage();
    await screen.findByRole('button', { name: 'Leave household' });
    expect(screen.queryByRole('button', { name: 'Add person' })).not.toBeInTheDocument();
  });

  it('offers an owner both the invitation and the managed member form', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add member' }));
    expect(dialog.getByRole('tab', { name: 'By email' })).toHaveAttribute('aria-selected', 'true');
    expect(dialog.getByRole('tab', { name: 'Managed member' })).toBeInTheDocument();
  });

  it('lets an adult add a managed member and nothing else', async () => {
    household = { ...fixture, myRole: 'Adult' };
    const post = vi.fn();
    server.use(
      http.post(`${BASE}/api/households/home-1/managed-members`, async ({ request }) => {
        post(await request.json());
        return new HttpResponse(null, { status: 201 });
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add managed member' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'Create a profile for someone without a login, such as a child.',
    );
    expect(dialog.getAllByText(/Create a profile for someone without a login/)).toHaveLength(1);
    expect(dialog.queryByRole('tablist')).not.toBeInTheDocument();
    expect(dialog.queryByRole('tabpanel')).not.toBeInTheDocument();
    expect(dialog.queryByLabelText('Email address')).not.toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText('Display name'), 'Taylor');
    await userEvent.click(dialog.getByRole('button', { name: 'Add member' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(post).toHaveBeenCalledWith({
      displayName: 'Taylor',
      role: 'Child',
      email: null,
      nickname: null,
    });
  });

  it.each(['managed', 'invite'] as const)('submits the %s add-member flow', async (mode) => {
    const post = vi.fn();
    const endpoint = mode === 'managed' ? 'managed-members' : 'invitations';
    server.use(
      http.post(`${BASE}/api/households/home-1/${endpoint}`, async ({ request }) => {
        post(await request.json());
        return mode === 'managed'
          ? new HttpResponse(null, { status: 204 })
          : HttpResponse.json({ invitationId: 'invite-1' });
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.click(
      dialog.getByRole('tab', { name: mode === 'managed' ? 'Managed member' : 'By email' }),
    );
    await userEvent.type(
      dialog.getByLabelText(mode === 'managed' ? 'Display name' : 'Email address'),
      mode === 'managed' ? 'Taylor' : 'jo@example.com',
    );
    await userEvent.click(
      dialog.getByRole('button', { name: mode === 'invite' ? 'Invite by email' : 'Add member' }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(post).toHaveBeenCalledWith(
      mode === 'managed'
        ? { displayName: 'Taylor', role: 'Child', email: null, nickname: null }
        : { email: 'jo@example.com', role: 'Adult' },
    );
    if (mode !== 'managed')
      expect(
        screen.getByText('Invitation created. They must accept it before they join.'),
      ).toBeInTheDocument();
  });

  it('keeps failed invitation form open with entered values', async () => {
    server.use(
      http.post(
        `${BASE}/api/households/home-1/invitations`,
        () => new HttpResponse(null, { status: 409 }),
      ),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.click(dialog.getByRole('tab', { name: 'By email' }));
    await userEvent.type(dialog.getByLabelText('Email address'), 'jo@example.com');
    await userEvent.click(dialog.getByRole('button', { name: 'Invite by email' }));
    await dialog.findByRole('alert');
    expect(dialog.getByLabelText('Email address')).toHaveValue('jo@example.com');
  });

  it('requires confirmation before removing a member', async () => {
    const remove = vi.fn();
    server.use(
      http.delete(`${BASE}/api/households/home-1/members/child`, () => {
        remove();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Sam' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove Sam' }));
    expect(remove).not.toHaveBeenCalled();
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }),
    );
    expect(remove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Sam' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove Sam' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' }),
    );
    await waitFor(() => {
      expect(remove).toHaveBeenCalledOnce();
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('lets an owner who removes themself leave, with nothing about being removed', async () => {
    household = {
      ...fixture,
      members: [fixture.members[0], { ...fixture.members[1], isManaged: false, role: 'Owner' }],
    } as Household;
    const remove = vi.fn();
    server.use(
      http.delete(`${BASE}/api/households/home-1/members/owner`, () => {
        remove();
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(`${BASE}/api/households/home-1/leave`, () => {
        household = null;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Alex' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Leave household' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText(/You will lose access/)).toBeInTheDocument();
    expect(dialog.queryByText(/This person/)).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByRole('heading', { name: 'Give your home a name' })).toBeVisible();
    expect(remove).not.toHaveBeenCalled();
    expect(screen.queryByText(/no longer a member/)).not.toBeInTheDocument();
  });

  it.each(['Leave household', 'Delete household'])(
    'does not bring the "%s" dialog back once it is done',
    async (name) => {
      household = {
        ...fixture,
        members: [...fixture.members, { ...fixture.members[0], personId: 'o2' } as never],
      };
      // Held back, so the dialog is gone from the page before the mutation finishes.
      const reload = Promise.withResolvers<undefined>();
      const gone = () => {
        household = null;
        return new HttpResponse(null, { status: 204 });
      };
      server.use(
        http.get(`${BASE}/api/households/home-1/invitations`, async () => {
          if (!household) await reload.promise;
          return HttpResponse.json([]);
        }),
        http.post(`${BASE}/api/households/home-1/leave`, gone),
        http.delete(`${BASE}/api/households/home-1`, gone),
        // The same id again, as after rejoining: only closing the dialog keeps it away then.
        http.post(`${BASE}/api/households`, () => {
          household = structuredClone(fixture);
          return new HttpResponse(null, { status: 201 });
        }),
      );
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name }));
      await userEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' }),
      );
      await screen.findByRole('heading', { name: 'Give your home a name' });
      reload.resolve(undefined);

      await userEvent.click(screen.getByRole('button', { name: 'Get started' }));

      // `hidden`: an open dialog would hide the page behind it from the role query.
      await screen.findByRole('button', { name: 'Leave household', hidden: true });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    },
  );

  /** Leaves and creates another household while the leave has not settled yet. */
  async function leaveAndStartAgain(id = 'home-2') {
    const second = { ...fixture, id };
    household = {
      ...fixture,
      members: [...fixture.members, { ...fixture.members[0], personId: 'o2' } as never],
    };
    server.use(
      http.post(`${BASE}/api/households/home-1/leave`, () => {
        household = null;
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(`${BASE}/api/households`, () => {
        household = second;
        return new HttpResponse(null, { status: 201 });
      }),
      http.get(`${BASE}/api/households/home-2/invitations`, () => HttpResponse.json([])),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const other = Promise.withResolvers<string>();
    renderPage('/household', { client, other: other.promise });
    await userEvent.click(await screen.findByRole('button', { name: 'Leave household' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Get started' }));
    await screen.findByRole('button', { name: 'Delete household', hidden: true });
    const settle = async () => {
      // Both the leave and the create are still waiting, so the order is the one under test.
      expect(client.isMutating()).toBe(2);
      other.resolve('loaded');
      await waitFor(() => {
        expect(client.isMutating()).toBe(0);
      });
    };
    return { settle };
  }

  it('does not show the old leave dialog in a new household while the leave settles', async () => {
    await leaveAndStartAgain();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a newer dialog open when the old leave settles late', async () => {
    const { settle } = await leaveAndStartAgain();
    await userEvent.click(screen.getByRole('button', { name: 'Delete household' }));

    await settle();

    expect(screen.getByRole('dialog', { name: 'Delete household' })).toBeInTheDocument();
  });

  it('keeps a newer dialog open when an old one for the same household settles late', async () => {
    const { settle } = await leaveAndStartAgain('home-1');
    // Rejoining brought the old dialog back; the person closes it and opens another.
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Delete household' }));

    await settle();

    expect(screen.getByRole('dialog', { name: 'Delete household' })).toBeInTheDocument();
  });

  it('keeps the dialog open with an error when leaving fails, and allows a retry', async () => {
    household = {
      ...fixture,
      members: [...fixture.members, { ...fixture.members[0], personId: 'o2' } as never],
    };
    let fail = true;
    server.use(
      http.post(`${BASE}/api/households/home-1/leave`, () => {
        if (fail) return new HttpResponse(null, { status: 500 });
        household = null;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Leave household' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.click(dialog.getByRole('button', { name: 'Confirm' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Could not save this change');

    fail = false;
    await userEvent.click(dialog.getByRole('button', { name: 'Confirm' }));

    await screen.findByRole('heading', { name: 'Give your home a name' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('accepts a pending invitation and then shows the joined household', async () => {
    household = null;
    const accept = vi.fn();
    server.use(
      http.get(`${BASE}/api/households/invitations/mine`, async () => {
        // The household reload wins the race, so the invitation list is gone from the page
        // before the mutation finishes. The confirmation must still show.
        if (household) await delay(100);
        return HttpResponse.json([
          {
            id: 'invite-1',
            householdId: 'home-1',
            householdName: 'Our home',
            role: 'Adult',
            createdAt: '2026-09-08T10:00:00Z',
            expiresAt: '2026-10-08T10:00:00Z',
          },
        ]);
      }),
      http.post(`${BASE}/api/households/invitations/invite-1/accept`, () => {
        accept();
        household = { ...fixture, myRole: 'Adult' };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    await screen.findByText('Our home invited you as Adult');
    const button = screen.getByRole('button', { name: 'Accept' });
    act(() => {
      // Twice before the button is disabled: only one may reach the server.
      button.click();
      button.click();
    });
    expect(await screen.findByText("You've joined the Our home household.")).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'Household', level: 1 });
    expect(accept).toHaveBeenCalledOnce();
  });

  it('declines a pending invitation without joining', async () => {
    household = null;
    let pending = true;
    server.use(
      http.get(`${BASE}/api/households/invitations/mine`, () =>
        HttpResponse.json(
          pending
            ? [
                {
                  id: 'invite-1',
                  householdId: 'home-1',
                  householdName: 'Our home',
                  role: 'Adult',
                  createdAt: '2026-09-08T10:00:00Z',
                  expiresAt: '2026-10-08T10:00:00Z',
                },
              ]
            : [],
        ),
      ),
      http.post(`${BASE}/api/households/invitations/invite-1/decline`, () => {
        pending = false;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    await screen.findByText('Our home invited you as Adult');
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('Invitation declined.')).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'Give your home a name' });
  });

  it('shows a loading state for pending invitations instead of treating it as none', async () => {
    household = null;
    server.use(
      http.get(`${BASE}/api/households/invitations/mine`, async () => {
        await delay('infinite');
        return HttpResponse.json([]);
      }),
    );
    renderPage();
    expect(await screen.findByText('Loading household…')).toBeInTheDocument();
  });

  it('shows a retryable error for pending invitations instead of treating it as none', async () => {
    household = null;
    let fail = true;
    server.use(
      http.get(`${BASE}/api/households/invitations/mine`, () =>
        fail ? new HttpResponse(null, { status: 500 }) : HttpResponse.json([]),
      ),
    );
    renderPage();
    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Could not load invitations.');
    expect(screen.getByRole('heading', { name: 'Give your home a name' })).toBeInTheDocument();
    fail = false;
    await userEvent.click(within(banner).getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('a profile that waits for somebody who signed in too early', () => {
    const REQUESTS = `${BASE}/api/persons/me/takeover-requests`;
    let requests: object[];

    beforeEach(() => {
      household = null;
      requests = [
        { personId: 'child', displayName: 'Sam', householdName: 'Our home', role: 'Child' },
      ];
      server.use(http.get(REQUESTS, () => HttpResponse.json(requests)));
    });

    it('is taken over only after a confirmation that says what happens', async () => {
      const accept = vi.fn();
      server.use(
        http.post(`${REQUESTS}/child/accept`, () => {
          accept();
          requests = [];
          household = { ...fixture, myRole: 'Child' };
          return new HttpResponse(null, { status: 204 });
        }),
      );
      renderPage();
      expect(await screen.findByText('Sam in Our home, as Child')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
      const dialog = within(screen.getByRole('dialog', { name: 'Take over the profile of Sam' }));
      expect(dialog.getByText(/This cannot be undone/)).toBeInTheDocument();
      expect(accept).not.toHaveBeenCalled();
      await userEvent.click(dialog.getByRole('button', { name: 'Confirm' }));

      expect(await screen.findByText("You've joined the Our home household.")).toBeInTheDocument();
      expect(await screen.findByRole('heading', { name: 'People' })).toBeInTheDocument();
      expect(accept).toHaveBeenCalledOnce();
    });

    it('says that it is loading, because the form to create a household is already there', async () => {
      let answer: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        answer = resolve;
      });
      server.use(
        http.get(REQUESTS, async () => {
          await held;
          return HttpResponse.json(requests);
        }),
      );
      renderPage();
      expect(
        await screen.findByText('Checking for a profile prepared for you…'),
      ).toBeInTheDocument();

      answer();
      expect(await screen.findByText('Sam in Our home, as Child')).toBeInTheDocument();
      expect(
        screen.queryByText('Checking for a profile prepared for you…'),
      ).not.toBeInTheDocument();
    });

    it('is declined once on a fast second click', async () => {
      const decline = vi.fn();
      server.use(
        http.post(`${REQUESTS}/child/decline`, () => {
          decline();
          requests = [];
          return new HttpResponse(null, { status: 204 });
        }),
      );
      renderPage();
      const button = await screen.findByRole('button', { name: 'Decline' });
      act(() => {
        button.click();
        button.click();
      });

      expect(await screen.findByText('Profile declined.')).toBeInTheDocument();
      expect(decline).toHaveBeenCalledOnce();
    });

    it('can be declined', async () => {
      server.use(
        http.post(`${REQUESTS}/child/decline`, () => {
          requests = [];
          return new HttpResponse(null, { status: 204 });
        }),
      );
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Decline' }));

      expect(await screen.findByText('Profile declined.')).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.queryByText('Sam in Our home, as Child')).not.toBeInTheDocument();
      });
    });

    it('says so when the owner has withdrawn it meanwhile', async () => {
      server.use(
        http.post(`${REQUESTS}/child/accept`, () =>
          HttpResponse.json({ code: 'household.takeover_request_not_found' }, { status: 404 }),
        ),
      );
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Accept' }));
      const dialog = within(screen.getByRole('dialog'));
      await userEvent.click(dialog.getByRole('button', { name: 'Confirm' }));

      expect(await dialog.findByRole('alert')).toHaveTextContent(
        'This profile is no longer waiting for you.',
      );
    });

    it('does not stay hidden when it cannot be loaded', async () => {
      server.use(http.get(REQUESTS, () => new HttpResponse(null, { status: 500 })));
      renderPage();
      const banner = await screen.findByRole('alert');
      expect(banner).toHaveTextContent('Could not load the profiles prepared for you.');

      server.use(http.get(REQUESTS, () => HttpResponse.json(requests)));
      await userEvent.click(within(banner).getByRole('button', { name: 'Retry' }));
      expect(await screen.findByText('Sam in Our home, as Child')).toBeInTheDocument();
    });
  });

  it('blocks feature access when person sync fails', async () => {
    server.use(
      http.post(`${BASE}/api/persons/me/sync`, () => new HttpResponse(null, { status: 500 })),
    );
    renderPage('/diet-planner');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your household');
    expect(screen.queryByText('Diet planner')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Get started' })).not.toBeInTheDocument();
  });

  it('renames the household and reports success', async () => {
    server.use(
      http.put(`${BASE}/api/households/home-1`, async ({ request }) => {
        const body = (await request.json()) as { name: string };
        household = { ...fixture, name: body.name };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    const name = await screen.findByLabelText('Household name');
    await userEvent.clear(name);
    await userEvent.type(name, 'New home');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/^New home · 2 people/)).toBeInTheDocument();
    expect(await screen.findByText('Household name saved.')).toBeInTheDocument();
  });

  it.each(['leave', 'delete'] as const)('returns to setup after confirming %s', async (action) => {
    if (action === 'leave') household = { ...fixture, myRole: 'Adult' };
    const perform = vi.fn(() => {
      household = null;
      return new HttpResponse(null, { status: 204 });
    });
    server.use(
      action === 'leave'
        ? http.post(`${BASE}/api/households/home-1/leave`, perform)
        : http.delete(`${BASE}/api/households/home-1`, perform),
    );
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', {
        name: action === 'leave' ? 'Leave household' : 'Delete household',
      }),
    );
    expect(perform).not.toHaveBeenCalled();
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' }),
    );
    await screen.findByRole('heading', { name: 'Give your home a name' });
    expect(perform).toHaveBeenCalledOnce();
  });

  it('revokes a pending invitation after confirmation', async () => {
    let pending = true;
    server.use(
      http.get(`${BASE}/api/households/home-1/invitations`, () =>
        HttpResponse.json(
          pending
            ? [
                {
                  id: 'invite-1',
                  email: 'jo@example.com',
                  role: 'Adult',
                  status: 'Pending',
                  createdAt: '2026-09-08T10:00:00Z',
                  expiresAt: '2026-10-08T10:00:00Z',
                },
              ]
            : [],
        ),
      ),
      http.delete(`${BASE}/api/households/home-1/invitations/invite-1`, () => {
        pending = false;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Revoke invitation for jo@example.com' }),
    );
    expect(pending).toBe(true);
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' }),
    );
    expect(await screen.findByText(/No pending invitations\./)).toBeInTheDocument();
  });

  describe('role changes', () => {
    const members: Household['members'] = [
      ...fixture.members.slice(0, 1),
      {
        personId: 'jo',
        displayName: 'Jo',
        role: 'Adult',
        isManaged: false,
        nickname: null,
        avatarUrl: null,
        pendingEmail: null,
        awaitsAcceptance: false,
      },
    ];

    function recordChanges() {
      const change = vi.fn();
      server.use(
        http.put(`${BASE}/api/households/home-1/members/:personId/role`, async ({ request }) => {
          change(await request.json());
          return new HttpResponse(null, { status: 204 });
        }),
      );
      return change;
    }

    it.each([
      ['Adult', 'Owner', /Jo will become an owner and can rename or delete/],
      ['Guest', 'Owner', /Jo will become an owner/],
      ['Owner', 'Adult', /Jo will become Adult and can no longer manage the household\./],
      ['Owner', 'Child', /become Child and can no longer manage the household, edit shared/],
      ['Owner', 'Guest', /become Guest and can no longer manage the household, edit shared/],
      ['Adult', 'Child', /Jo will become Child and can no longer edit shared resources/],
      ['Adult', 'Guest', /Jo will become Guest and can no longer edit/],
      ['Child', 'Adult', /Jo will become Adult and can edit shared resources/],
      ['Guest', 'Adult', /Jo will become Adult and can edit/],
    ])('asks before changing %s to %s', async (from, to, question) => {
      household = { ...fixture, members: [members[0], { ...members[1], role: from }] } as Household;
      const change = recordChanges();
      renderPage();

      await userEvent.selectOptions(await screen.findByLabelText('Role for Jo'), to);
      const dialog = within(screen.getByRole('dialog', { name: 'Change the role of Jo' }));
      expect(dialog.getByText(question)).toBeInTheDocument();
      expect(change).not.toHaveBeenCalled();
      await userEvent.click(dialog.getByRole('button', { name: 'Confirm' }));

      expect(await screen.findByText(`Jo: role changed to ${to}.`)).toBeInTheDocument();
      expect(change).toHaveBeenCalledExactlyOnceWith({ role: to });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it.each([
      ['Child', 'Guest'],
      ['Guest', 'Child'],
    ])('changes %s to %s at once', async (from, to) => {
      household = { ...fixture, members: [members[0], { ...members[1], role: from }] } as Household;
      const change = recordChanges();
      renderPage();

      await userEvent.selectOptions(await screen.findByLabelText('Role for Jo'), to);

      expect(await screen.findByText(`Jo: role changed to ${to}.`)).toBeInTheDocument();
      expect(change).toHaveBeenCalledExactlyOnceWith({ role: to });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('changes nothing when the question is cancelled', async () => {
      household = { ...fixture, members };
      const change = recordChanges();
      renderPage();

      await userEvent.selectOptions(await screen.findByLabelText('Role for Jo'), 'Owner');
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.getByLabelText('Role for Jo')).toHaveValue('Adult');
      expect(change).not.toHaveBeenCalled();
    });

    it.each([
      ['Adult', /You will become Adult and can no longer manage the household\. Only/],
      ['Guest', /You will become Guest and .* shared budget\. Only another owner/],
    ])('tells an owner who becomes %s that the change is about them', async (role, question) => {
      household = {
        ...fixture,
        members: [members[0], { ...members[1], role: 'Owner' }],
      } as Household;
      renderPage();

      await userEvent.selectOptions(await screen.findByLabelText('Role for Alex'), role);

      expect(screen.getByText(question)).toBeInTheDocument();
    });

    it.each([
      ['a confirmed change', 'Adult'],
      ['a change applied at once', 'Guest'],
    ])('drops an old refusal after %s', async (_, next) => {
      let refuse = true;
      server.use(
        http.put(`${BASE}/api/households/home-1/members/child/role`, () => {
          if (!refuse) return new HttpResponse(null, { status: 204 });
          refuse = false;
          return HttpResponse.json({ code: 'household.member_not_found' }, { status: 422 });
        }),
      );
      renderPage();
      await userEvent.selectOptions(await screen.findByLabelText('Role for Sam'), 'Guest');
      await screen.findByRole('alert');

      await userEvent.selectOptions(screen.getByLabelText('Role for Sam'), next);
      if (next === 'Adult') {
        await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
      }

      expect(await screen.findByText(`Sam: role changed to ${next}.`)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('says why a change was refused', async () => {
      server.use(
        http.put(`${BASE}/api/households/home-1/members/child/role`, () =>
          HttpResponse.json({ code: 'household.member_not_found' }, { status: 422 }),
        ),
      );
      renderPage();

      await userEvent.selectOptions(await screen.findByLabelText('Role for Sam'), 'Guest');

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'This person is no longer in the household.',
      );
      expect(screen.queryByText(/role changed/)).not.toBeInTheDocument();
    });
  });

  describe('the owner role', () => {
    it('is not offered in the role choice of a managed member', async () => {
      renderPage();

      const roles = within(await screen.findByLabelText('Role for Sam'));

      expect(roles.queryByRole('option', { name: 'Owner' })).not.toBeInTheDocument();
      expect(roles.getAllByRole('option')).toHaveLength(3);
      expect(
        within(screen.getByLabelText('Role for Alex')).getByRole('option', { name: 'Owner' }),
      ).toBeInTheDocument();
    });

    it.each(['By email', 'Managed member'])('is not offered when adding: %s', async (tab) => {
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Add person' }));
      const dialog = within(screen.getByRole('dialog'));
      await userEvent.click(dialog.getByRole('tab', { name: tab }));

      const options = within(dialog.getByLabelText('Role')).getAllByRole('option');

      expect(options.map((option) => option.textContent)).toEqual(['Adult', 'Child', 'Guest']);
    });
  });

  it('gives a duplicate invitation its own reason', async () => {
    server.use(
      http.post(`${BASE}/api/households/home-1/invitations`, () =>
        HttpResponse.json({ code: 'household.duplicate_invitation' }, { status: 422 }),
      ),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Add person' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Email address'), 'jo@example.com');
    await userEvent.click(dialog.getByRole('button', { name: 'Invite by email' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'There is already a pending invitation for this person.',
    );
  });

  describe('a person removed while the app is open', () => {
    const notice = "You're no longer a member of Our home.";

    function Failing({ status }: { status: number }) {
      const { refetch } = useQuery({
        queryKey: ['elsewhere'],
        queryFn: () => Promise.reject(Object.assign(new Error('refused'), { status })),
        enabled: false,
        retry: false,
      });
      return (
        <button type="button" onClick={() => void refetch()}>
          Load elsewhere
        </button>
      );
    }

    it.each([403, 404])(
      'is told so when another module gets a %s on its own route',
      async (status) => {
        const Wrapper = createWrapper();
        render(
          <Wrapper>
            <ToastProvider>
              <MemoryRouter initialEntries={['/budget']}>
                <HouseholdProvider>
                  <HouseholdRequired>
                    <Routes>
                      <Route path="/household" element={<HouseholdPage />} />
                      <Route path="/budget" element={<Failing status={status} />} />
                    </Routes>
                  </HouseholdRequired>
                </HouseholdProvider>
              </MemoryRouter>
            </ToastProvider>
          </Wrapper>,
        );
        const load = await screen.findByRole('button', { name: 'Load elsewhere' });
        household = null;

        await userEvent.click(load);

        expect(await screen.findByText(notice)).toBeInTheDocument();
      },
    );

    it('is told so after a refused change', async () => {
      server.use(
        http.put(`${BASE}/api/households/home-1`, () => {
          household = null;
          return HttpResponse.json({ code: 'household.not_member' }, { status: 403 });
        }),
      );
      renderPage();
      await userEvent.type(await screen.findByLabelText('Household name'), ' 2');

      await userEvent.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText(notice)).toBeInTheDocument();
    });

    it.each(['leave', 'delete'] as const)('is not told so after their own %s', async (action) => {
      if (action === 'leave') household = { ...fixture, myRole: 'Adult' };
      const gone = () => {
        household = null;
        return new HttpResponse(null, { status: 204 });
      };
      server.use(
        http.post(`${BASE}/api/households/home-1/leave`, gone),
        http.delete(`${BASE}/api/households/home-1`, gone),
      );
      renderPage();
      await userEvent.click(
        await screen.findByRole('button', {
          name: action === 'leave' ? 'Leave household' : 'Delete household',
        }),
      );
      await userEvent.click(
        within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm' }),
      );
      await screen.findByRole('heading', { name: 'Give your home a name' });

      expect(screen.queryByText(/no longer a member/)).not.toBeInTheDocument();
    });
  });
});

describe('what other modules still hold open', () => {
  beforeAll(() => {
    registerModule({
      ...householdModule,
      name: 'notice-test',
      departureNotice: ({ name, isSelf }) => (
        <p>{`Still open for ${name}, self: ${String(isSelf)}`}</p>
      ),
    });
  });

  it('is shown when removing somebody, and does not block it', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Sam' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove Sam' }));
    const dialog = within(screen.getByRole('dialog'));

    expect(dialog.getByText('Still open for Sam, self: false')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });

  it('is shown when leaving, and not when deleting the household', async () => {
    household = { ...fixture, myRole: 'Owner' };
    household.members = [
      ...fixture.members,
      ...fixture.members.slice(0, 1).map((member) => ({ ...member, personId: 'o2' })),
    ];
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Leave household' }));
    expect(screen.getByText('Still open for Alex, self: true')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await userEvent.click(screen.getByRole('button', { name: 'Delete household' }));

    expect(screen.queryByText(/Still open for/)).not.toBeInTheDocument();
  });
});
