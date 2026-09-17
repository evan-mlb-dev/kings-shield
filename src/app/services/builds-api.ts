import { inject, Injectable, InjectionToken } from '@angular/core';
import type { NewBuild, SharedBuild } from '../shared/shared-builds';
import type { GameId } from './save-file-parser';

/**
 * Addresses of the Neon database (see the folder database). They are public, as anything the site
 * uses: what visitors may do is decided by the rules of the database. Empty: no community
 * builds.
 */
export const BUILDS_DATABASE = new InjectionToken('BUILDS_DATABASE', {
  providedIn: 'root',
  factory: () => ({
    /** "Auth URL" of Neon, ending with /auth */
    auth: 'https://ep-sweet-night-bhsowrsk.neonauth.c-10.eu-central-1.aws.neon.tech/neondb/auth',
    /** "Data API URL" of Neon, ending with /rest/v1 */
    data: 'https://ep-sweet-night-bhsowrsk.apirest.c-10.eu-central-1.aws.neon.tech/neondb/rest/v1',
  }),
});

const COLUMNS =
  'id,created_at,game,species,ability,innates,item,nature,moves,evs,unrestricted,level_cap,title,note,author,upvotes,downvotes';
const MOST = 300;
/** Random, never shown: which builds in the database are those of this browser */
const OWNER_KEY = 'king_shield_builds_key';

function browserKey(): string {
  try {
    const known = localStorage.getItem(OWNER_KEY);
    if (known) return known;
    const key = crypto.randomUUID();
    localStorage.setItem(OWNER_KEY, key);
    return key;
  } catch {
    // Storage unavailable: its builds will not be replaced
    return crypto.randomUUID();
  }
}

export type Votes = Required<Pick<SharedBuild, 'upvotes' | 'downvotes'>>;

export interface Account {
  name: string;
  key: string;
  google: boolean;
  /** Builds of the player, public or not */
  kept: SharedBuild[];
}

/** What the database refuses, by the name it gives to it */
const REFUSALS: Record<string, string> = {
  too_many_builds: 'Many builds were just posted. Try again later.',
  name_taken: 'This nickname is taken. Sign in if it is yours, or pick another.',
  reserved_: 'This nickname is reserved. Pick another.',
  too_many_accounts: 'Many accounts were just created. Try again later.',
  too_many_tries: 'Too many wrong passwords. Try again in 15 minutes.',
  own_build: 'You cannot vote for your own build.',
  no_build: 'This build is no longer there.',
  too_many_votes: 'Many votes were just sent. Try again later.',
  too_many_requests: 'Many messages were just sent. Try again later.',
  google_used: 'This Google account is already linked to another nickname.',
  authors_kept_check: 'You have too many builds to keep them all in your account.',
};

/** Builds and accounts of the players, in the database. The errors thrown can be shown as they are */
@Injectable({ providedIn: 'root' })
export class BuildsApi {
  private readonly urls = inject(BUILDS_DATABASE);
  readonly open = !!(this.urls.auth && this.urls.data);

  private token: { value: string; until: number } | null = null;
  private asking: Promise<string> | null = null;

  /** The latest first */
  async list(game: GameId): Promise<SharedBuild[]> {
    const query = new URLSearchParams({
      select: COLUMNS,
      game: `eq.${game}`,
      order: 'created_at.desc',
      limit: String(MOST),
    });
    const response = await this.request(`/builds?${query}`);
    return (await response.json()) as SharedBuild[];
  }

  /**
   * 6 at most, shown at once. Each replaces the one this account, or else this browser, had
   * for the same Pokémon and level cap.
   * Returns how many are new: the others were already there.
   */
  async post(builds: readonly NewBuild[], account?: string): Promise<number> {
    const key = account ?? browserKey();
    return Number(await this.call('post_builds', { new_key: key, new_builds: builds }));
  }

  /** Anonymous: nothing but these is sent */
  async sendFeedback(category: string, text: string): Promise<void> {
    await this.request('/rpc/request_feature', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ new_category: category, new_request: text }),
    });
  }

  // ---------- Votes ----------
  /** 1: up, -1: down, 0: none */
  vote(id: number, value: number, account?: string): Promise<Votes> {
    const key = account ?? browserKey();
    return this.call('vote', { voter_key: key, build_id: id, new_value: value });
  }

  /** By ID of build */
  myVotes(account?: string): Promise<Record<string, -1 | 1>> {
    return this.call('my_votes', { voter_key: account ?? browserKey() });
  }

  // ---------- Accounts ----------
  /** The builds this browser posted follow. Without a secret: for the Google user of the token */
  signUp(name: string, secret: string | null, token?: string): Promise<Account> {
    const body = { new_name: name, new_password: secret, old_key: browserKey() };
    return this.call('sign_up', body, token);
  }

  /** Null: wrong name or password */
  signIn(name: string, secret: string): Promise<Account | null> {
    return this.call('sign_in', { known_name: name, known_password: secret });
  }

  /** Null: it is gone. With builds, keeps them in it */
  account(key: string, kept?: readonly SharedBuild[]): Promise<Account | null> {
    return this.call('my_account', { known_key: key, ...(kept && { new_kept: kept }) });
  }

  /** The one linked to this Google account, else links the one of the key. Null: neither */
  googleAccount(token: string, key?: string): Promise<Account | null> {
    return this.call('google_account', { known_key: key ?? null }, token);
  }

  /** Where to sign in with Google, to come back to a page of the site with a verifier */
  async googleUrl(back: string): Promise<string> {
    const { url } = await this.google('/sign-in/social', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'google',
        callbackURL: back,
        errorCallbackURL: back,
        disableRedirect: true,
      }),
    });
    return url;
  }

  /** A short-lived pass, as the user of Google who came back with this verifier */
  async googleToken(verifier: string): Promise<string> {
    const query = new URLSearchParams({ neon_auth_session_verifier: verifier });
    await this.google(`/get-session?${query}`);
    const { token } = await this.google('/token');
    // It is enough: this browser does not stay signed in with Google
    void this.google('/sign-out', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }).catch(() => undefined);
    return token;
  }

  private async google(path: string, init: RequestInit = {}): Promise<Record<string, string>> {
    try {
      const response = await fetch(this.urls.auth + path, { ...init, credentials: 'include' });
      const answer = response.ok && (await response.json());
      if (answer) return answer;
    } catch {
      // Told below
    }
    throw new Error('Google did not sign you in. Try again.');
  }

  private async call<T>(name: string, body: object, token?: string): Promise<T> {
    const init = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    };
    return (await this.request(`/rpc/${name}`, init, token)).json();
  }

  private async request(path: string, init: RequestInit = {}, token?: string): Promise<Response> {
    let response: Response;
    try {
      const headers = {
        ...init.headers,
        Authorization: `Bearer ${token ?? (await this.visitor())}`,
      };
      response = await fetch(this.urls.data + path, { ...init, headers });
    } catch {
      throw new Error('The database cannot be reached right now. Try again later.');
    }
    if (response.ok) return response;
    if (response.status === 401 && !token) this.token = null;
    const { message = '' } = await response.json().catch(() => ({}));
    const refusal = Object.keys(REFUSALS).find((code) => String(message).includes(code));
    if (refusal) throw new Error(REFUSALS[refusal]);
    throw new Error(
      init.method === 'POST'
        ? 'It failed. Try again later.'
        : 'The builds cannot be read right now. Try again later.',
    );
  }

  /** A short-lived pass given to any visitor, without an account */
  private async visitor(): Promise<string> {
    if (this.token && this.token.until > Date.now()) return this.token.value;
    // Asked for once by the requests sent together
    this.asking ??= this.newToken().finally(() => (this.asking = null));
    return this.asking;
  }

  private async newToken(): Promise<string> {
    const response = await fetch(`${this.urls.auth}/token/anonymous`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { token, expires_at: expires } = await response.json();
    // In seconds or in milliseconds; renewed a little before
    const until = (expires < 1e12 ? expires * 1000 : expires) - 30_000;
    this.token = { value: token, until };
    return token;
  }
}
