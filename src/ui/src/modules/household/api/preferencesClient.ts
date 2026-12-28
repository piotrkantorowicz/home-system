import { getValidToken, redirectToLogin, tryRenewToken } from '@shared/api/tokenInterceptor';
import { userManager } from '@shared/auth/userManager';
import createClient from 'openapi-fetch';

import { baseUrl } from './client';

import type { paths } from './generated/schema';

/** Requests for one account's preferences, sent with that account's token. */
export function preferencesClient(subject: string) {
  return createClient<paths>({ baseUrl, fetch: (request) => fetchAs(subject, request) });
}

/** The stored token, if it is this account's. One read, so that the two cannot differ. */
async function tokenOf(subject: string) {
  const user = await userManager.getUser();
  return user?.profile.sub === subject ? user.access_token : null;
}

async function fetchAs(subject: string, request: Request): Promise<Response> {
  // Renews a token that is about to expire.
  await getValidToken();
  const token = await tokenOf(subject);
  if (!token) throw new Error('Another account is signed in');
  request.headers.set('Authorization', `Bearer ${token}`);
  const retry = request.clone();
  const response = await fetch(request);
  if (response.status !== 401) return response;
  if (!(await tryRenewToken())) {
    redirectToLogin();
    return response;
  }
  const renewed = await tokenOf(subject);
  if (!renewed) return response;
  retry.headers.set('Authorization', `Bearer ${renewed}`);
  return fetch(retry);
}
