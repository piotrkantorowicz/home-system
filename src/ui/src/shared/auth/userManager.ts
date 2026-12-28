import { ErrorResponse, UserManager } from 'oidc-client-ts';

import { oidcConfig } from './authConfig';

/** Authentik refused the grant: no retry of the same request can get past this. */
export function isRefusal(error: unknown): boolean {
  return (
    error instanceof ErrorResponse &&
    ['invalid_grant', 'login_required'].includes(error.error ?? '')
  );
}

// How long to wait for another tab to store the token it got in place of the one we lost.
const WINNER_CHECKS = 5;
const WINNER_WAIT_MS = 200;
// A suspended tab can hold the lock for good. After this, renew without it: newerUser covers that.
const LOCK_WAIT_MS = 15_000;

/**
 * Tabs share the user store and renew at the same moment, while Authentik rotates refresh
 * tokens: using one twice is refused. Renewals therefore take turns across tabs, and a refusal
 * counts only if no other tab has stored a newer token.
 */
class SharedStoreUserManager extends UserManager {
  /** Revocation is best effort: a failed one must not keep the user signed in. */
  override async signoutRedirect(args?: Parameters<UserManager['signoutRedirect']>[0]) {
    // Unlike revocation, sign-out cannot go on without the metadata: fail before anything changes.
    await this.metadataService.getMetadata();
    // The refresh token first, and each on its own: one failure must not skip the other.
    for (const type of ['refresh_token', 'access_token'] as const) {
      try {
        await this.revokeTokens([type]);
      } catch (error) {
        // Authentik's revoke endpoint sends no CORS headers, so outside the dev proxy it fails.
        console.warn(`Revoking the ${type} failed:`, (error as Error).message);
      }
    }
    // A failure from here on leaves the user signed in, with the refresh token already revoked.
    return super.signoutRedirect(args);
  }

  override async signinSilent(args?: Parameters<UserManager['signinSilent']>[0]) {
    const spent = (await this._loadUser())?.refresh_token;
    const renew = async () => {
      // Another tab may have renewed while this one waited for its turn.
      const renewed = await this.newerUser(spent);
      if (renewed) return renewed;
      try {
        // oidc-client-ts drops its 10 s default unless it is passed: without it the token
        // request never times out. A timeout is a temporary failure, not a refusal.
        return await super.signinSilent({ silentRequestTimeoutInSeconds: 10, ...args });
      } catch (error) {
        if (!isRefusal(error)) throw error;
        // Without locks (or across an old tab) the winner may still be storing its token.
        for (let check = 0; check < WINNER_CHECKS; check++) {
          const winner = await this.newerUser(spent);
          if (winner) return winner;
          await new Promise((resolve) => setTimeout(resolve, WINNER_WAIT_MS));
        }
        throw error;
      }
    };
    return 'locks' in navigator ? this.inTurn(renew) : renew();
  }

  /** Runs under the cross-tab lock, or without it if it does not come free in time. */
  private async inTurn<T>(run: () => Promise<T>): Promise<T> {
    const limit = new AbortController();
    const timer = setTimeout(() => {
      limit.abort();
    }, LOCK_WAIT_MS);
    const lock = { granted: false };
    try {
      return await navigator.locks.request(
        `oidc-renew:${this.settings.client_id}`,
        { signal: limit.signal },
        () => {
          lock.granted = true;
          return run();
        },
      );
    } catch (error) {
      if (lock.granted || !limit.signal.aborted) throw error;
      return await run();
    } finally {
      clearTimeout(timer);
    }
  }

  /** The stored user, if its refresh token is not the one we started with. */
  private async newerUser(spent: string | undefined) {
    // Read quietly: getUser() would restart the expiry timers, and with them the renewal.
    const user = await this._loadUser();
    if (!spent || !user?.refresh_token || user.refresh_token === spent || user.expired) return null;
    // Raises userLoaded, so this tab takes the token over and restarts its timers.
    return this.getUser(true);
  }
}

// Shared UserManager instance used by both React (AuthProvider) and the API client.
// This ensures signinSilent() from the API interceptor uses the same state
// as the AuthProvider, preventing the "two managers" bug.
export const userManager = new SharedStoreUserManager(oidcConfig);
