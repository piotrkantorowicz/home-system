import { http, HttpResponse } from 'msw';

import { server } from './server';

type Values = Record<string, unknown>;

const EMPTY: Values = {
  language: null,
  theme: null,
  palette: null,
  energyUnit: null,
  weightUnit: null,
  volumeUnit: null,
  weekStart: null,
  thinSpaceThousands: null,
};

/** The preferences endpoints of one account, with the rules of the real ones. */
export function fakeAccount(stored: Values = {}) {
  let gate: Promise<void> | null = null;
  let open: () => void = () => undefined;
  const account = {
    values: { ...EMPTY, ...stored },
    patches: [] as Values[],
    offline: false,
    /** A field whose value is refused. */
    refuses: null as string | null,
    hold() {
      gate = new Promise((resolve) => {
        open = resolve;
      });
    },
    release() {
      gate = null;
      open();
    },
  };

  server.use(
    http.get('*/api/persons/me/preferences', () =>
      account.offline ? HttpResponse.error() : HttpResponse.json(account.values),
    ),
    http.patch('*/api/persons/me/preferences', async ({ request }) => {
      if (account.offline) return HttpResponse.error();
      const body = (await request.json()) as Values;
      account.patches.push(body);
      await gate;
      const { fillOnly, ...sent } = body;
      const refused = account.refuses;
      if (refused && refused in sent) {
        const name = refused.charAt(0).toUpperCase() + refused.slice(1);
        return HttpResponse.json({ errors: { [name]: ['no'] } }, { status: 400 });
      }
      for (const [field, value] of Object.entries(sent)) {
        if (!fillOnly || account.values[field] === null) account.values[field] = value;
      }
      return HttpResponse.json(account.values);
    }),
  );
  return account;
}
