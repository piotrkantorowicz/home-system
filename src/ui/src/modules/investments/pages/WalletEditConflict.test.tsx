import { queryClient } from '@shared/api/queryClient';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { onlineManager } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { investmentsModule } from '../index';

import InvestmentsPage from './InvestmentsPage';
import WalletDetailPage from './WalletDetailPage';

import type { Wallet } from '../types';
import type { FakeHouseholdState } from '@/test/utils/householdState';

import { server } from '@/test/mocks/server';
import { HouseholdStateContext } from '@/test/utils/householdState';
import { createWrapper } from '@/test/utils/queryWrapper';

const household: FakeHouseholdState = {
  household: { id: 'h1' },
  myRole: 'Owner',
  myPersonId: 'me',
  members: [{ personId: 'me', displayName: 'Alex', role: 'Owner', isManaged: false }],
};
vi.mock('@modules/household', async () => {
  const { useFakeHousehold } = await import('@/test/utils/householdState');
  return { useHousehold: useFakeHousehold };
});
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'alex' } } }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn(),
  redirectToLogin: vi.fn(),
}));

const BASE = 'http://localhost:5050';
const initial: Wallet = {
  id: 'w1',
  name: 'XTB main',
  institution: 'XTB',
  kind: 'Brokerage',
  currency: 'PLN',
  visibility: 'Shared',
  ownerPersonId: 'me',
  ownerName: 'Alex',
  isArchived: false,
  version: 3,
  createdAt: '2026-09-01T10:00:00Z',
  canChangeVisibility: true,
  canDelete: false,
  latestBalance: null,
  latestAsOf: null,
  latestBalancePln: null,
  previousBalance: null,
  changeSincePrevious: null,
  rate: null,
  rateMissing: false,
};

/** The server's wallet; `null` once the person can no longer see it. */
let stored: Wallet | null;
let puts: {
  name: string;
  visibility: string;
  institution: string;
  kind: string;
  version: number;
}[];

function changeElsewhere(change: Partial<Wallet>) {
  if (stored) stored = { ...stored, ...change, version: Number(stored.version) + 1 };
}

const notFound = () => new HttpResponse(null, { status: 404 });

function serveWallet(status = 200) {
  server.use(
    http.get(`${BASE}/api/investments/wallets/w1`, () => {
      if (status !== 200) return new HttpResponse(null, { status });
      return stored ? HttpResponse.json(stored) : notFound();
    }),
  );
}

const defaults = queryClient.getDefaultOptions();

beforeEach(() => {
  initI18n([investmentsModule]);
  // The app's own client: what a failed background refetch does to the page matters here.
  queryClient.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, retryDelay: 0 },
  });
  stored = initial;
  puts = [];
  const empty = { items: [], totalCount: 0, page: 1, pageSize: 20 };
  serveWallet();
  server.use(
    http.get(`${BASE}/api/investments/wallets`, () => {
      const items = stored ? [stored] : [];
      return HttpResponse.json({ items, totalCount: items.length, page: 1, pageSize: 100 });
    }),
    http.get(`${BASE}/api/investments/wallets/w1/snapshots`, () => HttpResponse.json(empty)),
    http.get(`${BASE}/api/investments/wallets/w1/contributions`, () => HttpResponse.json(empty)),
    http.get(`${BASE}/api/investments/net-worth`, () => notFound()),
    http.get(`${BASE}/api/investments/net-worth/history`, () => notFound()),
    http.put(`${BASE}/api/investments/wallets/w1`, async ({ request }) => {
      const body = (await request.json()) as (typeof puts)[number];
      puts.push(body);
      if (!stored) return notFound();
      if (body.version !== stored.version) return new HttpResponse(null, { status: 409 });
      if (body.visibility !== stored.visibility && !stored.canChangeVisibility)
        return new HttpResponse(null, { status: 403 });
      const { name, visibility, institution, kind } = body;
      changeElsewhere({ name, visibility, institution, kind });
      return HttpResponse.json(stored);
    }),
  );
});

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.clear();
  queryClient.setDefaultOptions(defaults);
});

const pages = {
  'the list of wallets': {
    element: <InvestmentsPage />,
    url: '/investments',
    opener: 'Actions for XTB main',
    async openEdit(name = 'XTB main') {
      await userEvent.click(await screen.findByRole('button', { name: `Actions for ${name}` }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    },
  },
  'the wallet page': {
    element: <WalletDetailPage />,
    url: '/investments/wallets/w1',
    opener: 'Edit',
    async openEdit() {
      await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    },
  },
};

describe.each(Object.entries(pages))('editing a wallet from %s', (_, page) => {
  async function openDialog() {
    const Wrapper = createWrapper(queryClient);
    render(
      <Wrapper>
        <HouseholdStateContext value={{ ...household }}>
          <ToastProvider>
            <MemoryRouter initialEntries={[page.url]}>
              <Routes>
                <Route path="/investments" element={page.element} />
                <Route path="/investments/wallets/:id" element={page.element} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </HouseholdStateContext>
      </Wrapper>,
    );
    await page.openEdit();
    return within(await screen.findByRole('dialog'));
  }
  type Dialog = Awaited<ReturnType<typeof openDialog>>;

  const nameField = (dialog: Dialog) => dialog.getByLabelText('Name');
  const visibilityField = (dialog: Dialog) => dialog.getByLabelText('Who can see it');
  const saveButton = (dialog: Dialog) => dialog.getByRole('button', { name: 'Save' });

  async function rename(dialog: Dialog, name: string) {
    await userEvent.clear(nameField(dialog));
    await userEvent.type(nameField(dialog), name);
  }

  async function saved() {
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  }

  it('shows the other change and what was not saved, and then saves over what it showed', async () => {
    const dialog = await openDialog();
    changeElsewhere({ name: 'Theirs', visibility: 'Private' });
    await rename(dialog, 'Mine & "more"');
    await userEvent.click(saveButton(dialog));

    expect(await dialog.findByText(/Someone else changed this wallet/)).toBeInTheDocument();
    expect(await dialog.findByText(/The fields now show/)).toBeInTheDocument();
    expect(nameField(dialog)).toHaveValue('Theirs');
    expect(visibilityField(dialog)).toHaveValue('Private');
    expect(dialog.getByText('Your unsaved name: “Mine & "more"”.')).toBeInTheDocument();
    // The visibility was not the person's change.
    expect(dialog.queryByText(/Your unsaved choice/)).not.toBeInTheDocument();

    await userEvent.click(saveButton(dialog));

    await saved();
    expect(puts).toEqual([
      {
        name: 'Mine & "more"',
        visibility: 'Shared',
        institution: 'XTB',
        kind: 'Brokerage',
        version: 3,
      },
      { name: 'Theirs', visibility: 'Private', institution: 'XTB', kind: 'Brokerage', version: 4 },
    ]);
  });

  it('saves a corrected institution and kind', async () => {
    const dialog = await openDialog();

    await userEvent.selectOptions(dialog.getByLabelText('Institution'), 'MBank');
    await userEvent.selectOptions(dialog.getByLabelText('Kind'), 'Savings');
    await userEvent.click(saveButton(dialog));

    await saved();
    expect(puts).toEqual([
      { name: 'XTB main', visibility: 'Shared', institution: 'MBank', kind: 'Savings', version: 3 },
    ]);
  });

  it('names an institution and kind that were not saved', async () => {
    const dialog = await openDialog();
    changeElsewhere({ name: 'Theirs' });
    await userEvent.selectOptions(dialog.getByLabelText('Institution'), 'MBank');
    await userEvent.selectOptions(dialog.getByLabelText('Kind'), 'Savings');
    await userEvent.click(saveButton(dialog));

    expect(await dialog.findByText('Your unsaved institution: mBank.')).toBeInTheDocument();
    expect(dialog.getByText('Your unsaved kind: Savings.')).toBeInTheDocument();
    expect(dialog.getByLabelText('Institution')).toHaveValue('XTB');
    expect(dialog.getByLabelText('Kind')).toHaveValue('Brokerage');
    expect(dialog.queryByText(/Your unsaved name/)).not.toBeInTheDocument();
  });

  it('names an unsaved institution and kind in Polish', async () => {
    const dialog = await openDialog();
    changeElsewhere({ name: 'Theirs' });
    await userEvent.selectOptions(dialog.getByLabelText('Institution'), 'MBank');
    await userEvent.selectOptions(dialog.getByLabelText('Kind'), 'Savings');
    await act(() => i18next.changeLanguage('pl'));
    try {
      await userEvent.click(dialog.getByRole('button', { name: 'Zapisz' }));

      expect(await dialog.findByText('Twoja niezapisana instytucja: mBank.')).toBeInTheDocument();
      expect(dialog.getByText(/^Twój niezapisany rodzaj: .+\.$/)).toBeInTheDocument();
    } finally {
      await act(() => i18next.changeLanguage('en'));
    }
  });

  it('does not call a save already there when only its kind differs', async () => {
    const dialog = await openDialog();
    changeElsewhere({ name: 'Mine', kind: 'Cash' });
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));

    expect(await dialog.findByText(/The fields now show/)).toBeInTheDocument();
    expect(dialog.queryByText(/already has what you entered/)).not.toBeInTheDocument();
    expect(dialog.getByLabelText('Kind')).toHaveValue('Cash');
  });

  it('keeps the version of what it shows when the data is refetched behind it', async () => {
    const dialog = await openDialog();
    changeElsewhere({ name: 'Theirs' });
    await act(() => queryClient.refetchQueries());
    await userEvent.selectOptions(visibilityField(dialog), 'Private');
    await userEvent.click(saveButton(dialog));

    await waitFor(() => {
      expect(puts).toHaveLength(1);
    });
    expect(puts).toEqual([
      {
        name: 'XTB main',
        visibility: 'Private',
        institution: 'XTB',
        kind: 'Brokerage',
        version: 3,
      },
    ]);
    expect(stored?.name).toBe('Theirs');
    expect(await dialog.findByText(/The fields now show/)).toBeInTheDocument();
    expect(nameField(dialog)).toHaveValue('Theirs');
    expect(dialog.getByText('Your unsaved choice of who can see it: Private.')).toBeInTheDocument();
    expect(dialog.queryByText(/Your unsaved name/)).not.toBeInTheDocument();
  });

  it('handles a second conflict right after the first, and still names the lost text', async () => {
    const dialog = await openDialog();
    changeElsewhere({ name: 'Second' });
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));
    await dialog.findByText(/The fields now show/);

    changeElsewhere({ name: 'Third' });
    await userEvent.click(saveButton(dialog));

    await waitFor(() => {
      expect(nameField(dialog)).toHaveValue('Third');
    });
    expect(dialog.getByText('Your unsaved name: “Mine”.')).toBeInTheDocument();

    await userEvent.click(saveButton(dialog));

    await saved();
    expect(puts.map((put) => put.version)).toEqual([3, 4, 5]);
  });

  it('keeps naming the lost text when the next save fails', async () => {
    const dialog = await openDialog();
    changeElsewhere({ name: 'Theirs' });
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));
    await dialog.findByText(/The fields now show/);

    server.use(
      http.put(
        `${BASE}/api/investments/wallets/w1`,
        () => new HttpResponse(null, { status: 500 }),
        { once: true },
      ),
    );
    await userEvent.click(saveButton(dialog));

    expect(await dialog.findByText("Couldn't save. Try again.")).toBeInTheDocument();
    expect(dialog.getByText('Your unsaved name: “Mine”.')).toBeInTheDocument();

    await userEvent.click(saveButton(dialog));

    await saved();
    expect(puts.at(-1)?.version).toBe(4);
  });

  /** The server applies the next save, and its answer never arrives. */
  function loseTheNextAnswer() {
    server.use(
      http.put(
        `${BASE}/api/investments/wallets/w1`,
        async ({ request }) => {
          const body = (await request.json()) as (typeof puts)[number];
          const { name, visibility, institution, kind } = body;
          changeElsewhere({ name, visibility, institution, kind });
          return new HttpResponse(null, { status: 502 });
        },
        { once: true },
      ),
    );
  }

  async function saveAndLoseTheAnswer(dialog: Dialog) {
    loseTheNextAnswer();
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));
    await dialog.findByText("Couldn't save. Try again.");
  }

  it.each([
    [
      'en',
      'This wallet already has what you entered: its name, institution, kind and who can see it.',
    ],
    ['pl', 'Ten portfel ma już to, co wpisano: nazwę, instytucję, rodzaj i to, kto go widzi.'],
  ])('says in %s only that the wallet has the values of a lost save', async (language, text) => {
    const dialog = await openDialog();
    await saveAndLoseTheAnswer(dialog);
    await act(() => i18next.changeLanguage(language));
    try {
      await userEvent.click(dialog.getByRole('button', { name: /^(Save|Zapisz)$/ }));

      // The whole text: nothing about somebody else, or about a change that was not saved.
      expect(await dialog.findByText(text)).toBeInTheDocument();
    } finally {
      await act(() => i18next.changeLanguage('en'));
    }
  });

  it('does not blame somebody else when a lost save may be what changed the wallet', async () => {
    const dialog = await openDialog();
    await saveAndLoseTheAnswer(dialog);
    serveWallet(500);
    await rename(dialog, 'Better');
    await userEvent.click(saveButton(dialog));

    const retry = await dialog.findByRole('button', { name: 'Try again' });
    expect(dialog.getByText(/An earlier save of yours may have gone through/)).toBeInTheDocument();
    expect(dialog.queryByText(/Someone else/)).not.toBeInTheDocument();
    serveWallet();
    await userEvent.click(retry);

    expect(await dialog.findByText(/may have gone through. The fields now show/)).toBeVisible();
    expect(nameField(dialog)).toHaveValue('Mine');
    expect(dialog.getByText('Your unsaved name: “Better”.')).toBeInTheDocument();

    // With the values on screen again, a new conflict is somebody else's.
    changeElsewhere({ name: 'Theirs' });
    await userEvent.click(saveButton(dialog));
    expect(await dialog.findByText(/Someone else changed this wallet/)).toBeInTheDocument();
  });

  it('does not save until the current values are loaded, and can ask for them again', async () => {
    const dialog = await openDialog();
    changeElsewhere({ name: 'Theirs' });
    serveWallet(500);
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));

    const retry = await dialog.findByRole('button', { name: 'Try again' });
    expect(dialog.getByText(/current values couldn't be loaded/)).toBeInTheDocument();
    expect(nameField(dialog)).toHaveValue('Mine');
    expect(saveButton(dialog)).toBeDisabled();
    await userEvent.type(nameField(dialog), '{Enter}');
    expect(puts).toHaveLength(1);

    serveWallet();
    await userEvent.click(retry);

    await waitFor(() => {
      expect(nameField(dialog)).toHaveValue('Theirs');
    });
    expect(dialog.getByText('Your unsaved name: “Mine”.')).toBeInTheDocument();
    expect(saveButton(dialog)).toBeEnabled();
  });

  it('keeps naming the lost text when the field is emptied before a new load', async () => {
    const dialog = await openDialog();
    changeElsewhere({ name: 'Second' });
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));
    await dialog.findByText(/The fields now show/);

    changeElsewhere({ name: 'Third' });
    serveWallet(500);
    await userEvent.click(saveButton(dialog));
    const retry = await dialog.findByRole('button', { name: 'Try again' });
    await userEvent.clear(nameField(dialog));
    serveWallet();
    await userEvent.click(retry);

    await waitFor(() => {
      expect(nameField(dialog)).toHaveValue('Third');
    });
    expect(dialog.getByText('Your unsaved name: “Mine”.')).toBeInTheDocument();
  });

  it('keeps Save off while the current values are on their way', async () => {
    const dialog = await openDialog();
    changeElsewhere({ name: 'Theirs' });
    let asked = 0;
    let answer: (() => void) | undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1`, async () => {
        asked += 1;
        await answered;
        return HttpResponse.json(stored);
      }),
    );
    await userEvent.click(saveButton(dialog));

    expect(await dialog.findByText(/Loading the current values/)).toBeInTheDocument();
    expect(saveButton(dialog)).toBeDisabled();
    await waitFor(() => {
      expect(asked).toBeGreaterThan(0);
    });
    answer?.();
    expect(await dialog.findByText(/The fields now show/)).toBeInTheDocument();
    expect(saveButton(dialog)).toBeEnabled();
  });

  it('cannot be left while the save is on its way, and closes when the answer comes', async () => {
    const dialog = await openDialog();
    let answer: (() => void) | undefined;
    server.use(
      http.put(`${BASE}/api/investments/wallets/w1`, async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return HttpResponse.json(stored);
      }),
    );
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));
    await waitFor(() => {
      expect(answer).toBeDefined();
    });

    await userEvent.keyboard('{Escape}');
    await userEvent.click(dialog.getByRole('button', { name: 'Close' }));

    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    answer?.();
    await saved();
  });

  it('says that a save made offline failed, keeps the text and lets the person leave', async () => {
    const dialog = await openDialog();
    let tried = 0;
    server.use(
      http.put(`${BASE}/api/investments/wallets/w1`, () => {
        tried += 1;
        return HttpResponse.error();
      }),
    );
    act(() => {
      onlineManager.setOnline(false);
    });
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));

    expect(await dialog.findByText("Couldn't save. Try again.")).toBeInTheDocument();
    expect(nameField(dialog)).toHaveValue('Mine');
    await userEvent.keyboard('{Escape}');
    await saved();
    // Nothing waits to be sent when the connection is back.
    await act(async () => {
      onlineManager.setOnline(true);
      await queryClient.resumePausedMutations();
    });
    expect(tried).toBe(1);
  });

  it('does not stay locked while the refresh after a refused save hangs', async () => {
    const dialog = await openDialog();
    server.use(
      http.put(`${BASE}/api/investments/wallets/w1`, () => new HttpResponse(null, { status: 500 })),
      // The list and the wallet page each have their own query to refresh.
      http.get(`${BASE}/api/investments/wallets`, () => new Promise<never>(() => undefined)),
      http.get(`${BASE}/api/investments/wallets/w1`, () => new Promise<never>(() => undefined)),
    );
    await userEvent.click(saveButton(dialog));

    expect(await dialog.findByText("Couldn't save. Try again.")).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('closes after an accepted save while the refresh hangs, and opens again with what was saved', async () => {
    const dialog = await openDialog();
    server.use(
      http.get(`${BASE}/api/investments/wallets`, () => new Promise<never>(() => undefined)),
      http.get(`${BASE}/api/investments/wallets/w1`, () => new Promise<never>(() => undefined)),
    );
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    // Read from the answer of the save: with the old version, the next save would conflict with this one.
    await page.openEdit('Mine');
    const again = within(await screen.findByRole('dialog'));
    expect(nameField(again)).toHaveValue('Mine');
    await rename(again, 'Mine again');
    await userEvent.click(saveButton(again));
    await waitFor(() => {
      expect(stored?.name).toBe('Mine again');
    });
  });

  it.each([
    [
      'is refused as not found',
      () => {
        stored = null;
      },
    ],
    [
      'is a conflict and the wallet is gone a moment later',
      () => {
        changeElsewhere({ name: 'Theirs' });
        serveWallet(404);
      },
    ],
  ])('says the wallet is gone when the save %s', async (_case, arrange) => {
    const dialog = await openDialog();
    await rename(dialog, 'Mine');
    arrange();
    await userEvent.click(saveButton(dialog));

    expect(await screen.findByText(/no longer available to you/)).toBeInTheDocument();
    const form = within(screen.getByRole('dialog'));
    expect(form.getByText('Your unsaved name: “Mine”.')).toBeInTheDocument();
    expect(saveButton(form)).toBeDisabled();
  });

  it('gives the focus back to what opened the form', async () => {
    const dialog = await openDialog();

    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: page.opener })).toHaveFocus();
    });
  });

  it('moves the focus to the heading when the wallet and what opened the form are gone', async () => {
    const dialog = await openDialog();
    stored = null;
    await userEvent.click(saveButton(dialog));
    await screen.findByText(/no longer available to you/);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: page.opener, hidden: true })).toBeNull();
    });

    await userEvent.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    });
  });

  it('locks the visibility when the right to change it is gone', async () => {
    const dialog = await openDialog();
    // A change of role leaves the wallet, and so its version, as it was.
    stored = { ...initial, canChangeVisibility: false };
    await userEvent.selectOptions(visibilityField(dialog), 'Private');
    await userEvent.click(saveButton(dialog));

    expect(await dialog.findByText(/can no longer change who can see/)).toBeInTheDocument();
    expect(dialog.queryByText(/Someone else/)).not.toBeInTheDocument();
    expect(visibilityField(dialog)).toBeDisabled();
    expect(visibilityField(dialog)).toHaveValue('Shared');
    expect(dialog.getByText('Your unsaved choice of who can see it: Private.')).toBeInTheDocument();

    await userEvent.click(saveButton(dialog));

    await saved();
    expect(puts.at(-1)).toEqual({
      name: 'XTB main',
      visibility: 'Shared',
      institution: 'XTB',
      kind: 'Brokerage',
      version: 3,
    });
  });

  it('shows a new visibility in a field the person may not change', async () => {
    stored = { ...initial, canChangeVisibility: false };
    const dialog = await openDialog();
    changeElsewhere({ visibility: 'Private' });
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));

    await dialog.findByText(/The fields now show/);
    expect(visibilityField(dialog)).toHaveValue('Private');
    await userEvent.click(saveButton(dialog));

    await saved();
    expect(puts.at(-1)).toEqual({
      name: 'XTB main',
      visibility: 'Private',
      institution: 'XTB',
      kind: 'Brokerage',
      version: 4,
    });
  });

  it('says that the wallet was archived meanwhile', async () => {
    const dialog = await openDialog();
    changeElsewhere({ isArchived: true });
    await rename(dialog, 'Mine');
    await userEvent.click(saveButton(dialog));

    expect(await dialog.findByText(/It is now archived/)).toBeInTheDocument();
  });

  it('says it in Polish', async () => {
    try {
      const dialog = await openDialog();
      await act(() => i18next.changeLanguage('pl'));
      changeElsewhere({ name: 'Theirs', isArchived: true, canChangeVisibility: false });
      await userEvent.selectOptions(dialog.getByLabelText('Kto go widzi'), 'Private');
      await userEvent.clear(dialog.getByLabelText('Nazwa'));
      await userEvent.type(dialog.getByLabelText('Nazwa'), 'Moja');
      await userEvent.click(dialog.getByRole('button', { name: 'Zapisz' }));

      expect(await dialog.findByText(/Ktoś inny zmienił ten portfel/)).toHaveTextContent(
        /Pola pokazują teraz.*zarchiwizowany.*Nie możesz już zmieniać/,
      );
      expect(dialog.getByText('Twoja niezapisana nazwa: „Moja”.')).toBeInTheDocument();
      expect(
        dialog.getByText('Twój niezapisany wybór, kto widzi portfel: Prywatny.'),
      ).toBeInTheDocument();
    } finally {
      await act(() => i18next.changeLanguage('en'));
    }
  });
});
