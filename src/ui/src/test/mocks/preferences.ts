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
    /** The Authorization header of every request. */
    tokens: [] as (string | null)[],
    /** How many of the next requests answer 401. */
    rejections: 0,
    offline: false,
    /** A field whose value is refused. */
    refuses: null as string | null,
    hold() {
      gate = new Promise((resolve) => {
        open = resolve;
      });
    },
    /** Resolves once a held request is released. */
    gate: () => gate,
    release() {
      gate = null;
      open();
    },
  };

  /** Records the token and answers for a server that cannot take the request. */
  function turnedAway(request: Request) {
    account.tokens.push(request.headers.get('Authorization'));
    if (account.offline) return HttpResponse.error();
    if (account.rejections === 0) return null;
    account.rejections -= 1;
    return new HttpResponse(null, { status: 401 });
  }

  server.use(
    http.get(
      '*/api/persons/me/preferences',
      ({ request }) => turnedAway(request) ?? HttpResponse.json(account.values),
    ),
    http.patch('*/api/persons/me/preferences', async ({ request }) => {
      const away = turnedAway(request);
      if (away) return away;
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
