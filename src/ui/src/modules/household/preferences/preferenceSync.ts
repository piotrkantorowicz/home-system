import { userManager } from '@shared/auth/userManager';
import { applyHere, chosenHere, forgetHere, valueHere } from '@shared/lib/localPreferences';
import {
  onPreferenceChanged,
  PREFERENCE_FIELDS,
  readSyncState,
  writeSyncState,
} from '@shared/lib/preferenceSync';

import { checkResponse } from '../api/client';
import { preferencesClient } from '../api/preferencesClient';

import type { components } from '../api/generated/schema';
import type {
  PreferenceDifference,
  PreferenceField,
  PreferenceSyncState,
  PreferenceValues,
} from '@shared/lib/preferenceSync';

type PreferencesDto = components['schemas']['PreferencesDto'];

const PATH = '/api/persons/me/preferences';
// A request that never answers would hold back every later one, and Settings would not say so.
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Keeps the local preferences of `subject` in step with the account until the returned function is called.
 * Not a query: the answer goes into the local stores, and writes have to reach the server in order.
 */
export function startPreferenceSync(
  subject: string,
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
): () => void {
  const api = preferencesClient(subject);
  const life = { stopped: false, again: false };
  let running = false;

  claim(subject);

  // A function, because narrowing cannot see that a trigger sets the flag while a request is awaited.
  const askedAgain = () => life.again && !life.stopped;

  async function run() {
    if (running) {
      life.again = true;
      return;
    }
    running = true;
    try {
      do {
        life.again = false;
        await step();
      } while (askedAgain());
    } catch {
      // The session or the storage could not be read. The next trigger tries again.
    } finally {
      running = false;
    }
  }

  /** The state, while it is still this account that the page and the token belong to. */
  async function mine(): Promise<PreferenceSyncState | null> {
    const user = await userManager.getUser();
    const state = readSyncState();
    return !life.stopped && user?.profile.sub === subject && state?.owner === subject
      ? state
      : null;
  }

  async function step() {
    const before = await mine();
    if (!before) return;
    const changed = valuesOf(before.unsaved);
    try {
      if (before.adopted) {
        const answer = await (before.unsaved.length > 0 ? save(changed, false) : load());
        await settle(answer, before, changed, []);
      } else {
        await adopt(before, changed);
      }
    } catch (error) {
      await fail(error, before, changed);
    }
  }

  /** The first meeting of this device and the account: the account wins, and an empty field takes the device's. */
  async function adopt(before: PreferenceSyncState, changed: PreferenceValues) {
    if (before.unsaved.length > 0) {
      await save(changed, false);
      // The local copy may have changed hands meanwhile, and what follows reads it.
      if (!(await mine())) return;
    }
    // What was changed here has just been sent; the rest may only fill what the account lacks.
    const here: PreferenceValues = Object.fromEntries(
      Object.entries(chosenHere()).filter(
        ([field]) => !before.unsaved.includes(field as PreferenceField),
      ),
    );
    const answer = await (Object.keys(here).length > 0 ? save(here, true) : load());
    const differences = PREFERENCE_FIELDS.flatMap((field): PreferenceDifference[] => {
      const device = here[field];
      const account = answer[field];
      return device === undefined || account === null || account === device
        ? []
        : [{ field, device, account }];
    });
    await settle(answer, before, changed, differences);
  }

  async function settle(
    answer: PreferencesDto,
    sent: PreferenceSyncState,
    changed: PreferenceValues,
    differences: PreferenceDifference[],
  ) {
    const state = await mine();
    if (!state) return;
    // A field changed again while the request was on its way still has to be sent.
    const unsaved = state.unsaved.filter((field) => !wasSent(field, sent, changed));
    applyHere(
      Object.fromEntries(
        Object.entries(answer).filter(([field]) => !unsaved.includes(field as PreferenceField)),
      ),
    );
    writeSyncState({
      ...state,
      adopted: true,
      unsaved,
      differences: (state.adopted ? state.differences : differences).filter(
        (d) => !unsaved.includes(d.field),
      ),
      failed: false,
    });
    if (unsaved.length > 0) life.again = true;
  }

  async function fail(error: unknown, sent: PreferenceSyncState, changed: PreferenceValues) {
    const state = await mine();
    if (!state) return;
    // Refused as it is: sending it again cannot help, so the account's value comes back. The other
    // fields of the same request are still good and are sent again.
    const sentAsIs = state.unsaved.filter((field) => wasSent(field, sent, changed));
    if (isRefused(error) && sentAsIs.length > 0) {
      const named = sentAsIs.filter((field) => error.fields.includes(field));
      const dropped = named.length > 0 ? named : sentAsIs;
      writeSyncState({
        ...state,
        unsaved: state.unsaved.filter((field) => !dropped.includes(field)),
        failed: false,
      });
      life.again = true;
      return;
    }
    // Offline, or the server is in trouble: everything stays, and the next run sends it.
    writeSyncState({ ...state, failed: state.unsaved.length > 0 });
  }

  async function load(): Promise<PreferencesDto> {
    return answerOf(await api.GET(PATH, { signal: AbortSignal.timeout(requestTimeoutMs) }));
  }

  async function save(values: PreferenceValues, fillOnly: boolean): Promise<PreferencesDto> {
    const body = { ...(values as Partial<PreferencesDto>), fillOnly };
    return answerOf(await api.PATCH(PATH, { body, signal: AbortSignal.timeout(requestTimeoutMs) }));
  }

  const sync = () => {
    void run();
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') sync();
  };
  const stopChanges = onPreferenceChanged(sync);
  window.addEventListener('online', sync);
  document.addEventListener('visibilitychange', onVisible);
  sync();

  return () => {
    life.stopped = true;
    stopChanges();
    window.removeEventListener('online', sync);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

/** Makes the local copy this account's. A copy of another account is dropped, never sent. */
function claim(subject: string) {
  const state = readSyncState();
  if (state?.owner === subject) return;
  if (state) forgetHere();
  // Without an owner the copy is from before preferences were saved, and is handed over once.
  writeSyncState({
    owner: subject,
    adopted: state !== null,
    unsaved: [],
    differences: [],
    failed: false,
  });
}

/** Whether the value on this device is still the one that went with the request. */
function wasSent(field: PreferenceField, sent: PreferenceSyncState, changed: PreferenceValues) {
  return sent.unsaved.includes(field) && valueHere(field) === changed[field];
}

function valuesOf(fields: readonly PreferenceField[]): PreferenceValues {
  const values: PreferenceValues = {};
  for (const field of fields) {
    const value = valueHere(field);
    if (value !== undefined) values[field] = value;
  }
  return values;
}

function answerOf(result: { data?: PreferencesDto; response: Response; error?: unknown }) {
  try {
    checkResponse(result);
  } catch (error) {
    throw Object.assign(error as Error, { fields: refusedFields(result.error) });
  }
  if (!result.data) throw new Error('The preferences came back empty');
  return result.data;
}

/** The fields that a validation problem names; the API writes them in PascalCase. */
function refusedFields(problem: unknown): string[] {
  const errors = (problem as { errors?: unknown } | null | undefined)?.errors;
  return typeof errors === 'object' && errors !== null
    ? Object.keys(errors).map((key) => key.charAt(0).toLowerCase() + key.slice(1))
    : [];
}

function isRefused(error: unknown): error is Error & { fields: string[] } {
  return typeof error === 'object' && error !== null && 'status' in error && error.status === 400;
}
