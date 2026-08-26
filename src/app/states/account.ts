import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { type Account, BuildsApi } from '../services/builds-api';
import { BuildsState } from './builds';

const STORAGE_KEY = 'king_shield_account';

interface Known {
  name: string;
  /** What lets this browser in: the password is not kept */
  key: string;
  /** Linked to a Google account */
  google: boolean;
  /** The builds of this browser are those of the account */
  synced: boolean;
}

function stored(): Known | null {
  try {
    const known = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return known?.name && known.key ? known : null;
  } catch {
    return null;
  }
}

/** Made out of the password in the browser, slow to guess: the password itself is never sent */
async function secretOf(name: string, password: string): Promise<string> {
  const bytes = (text: string) => new TextEncoder().encode(text.normalize('NFKC'));
  const salt = name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const key = await crypto.subtle.importKey('raw', bytes(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: bytes(`kings-shield:${salt}`), iterations: 600_000 },
    key,
    128,
  );
  // 32 hexadecimal digits, as the uuid of the database
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The optional account: a name nobody else can post with, and the builds of the player kept safe */
@Injectable({ providedIn: 'root' })
export class AccountState {
  private readonly api = inject(BuildsApi);
  private readonly builds = inject(BuildsState);

  private readonly known = signal(this.api.open ? stored() : null);
  readonly account = this.known.asReadonly();
  /** Why the builds are not safe in the account */
  readonly error = signal('');
  /** Signed in with Google, without an account linked to it yet */
  readonly googleWaiting = signal<string | null>(null);

  /** Builds of the account, as last seen there; null: not known yet, nothing is sent */
  private readonly remote = signal<string | null>(null);
  private readonly atStart = JSON.stringify(this.builds.mine());
  private saving = Promise.resolve();

  constructor() {
    const known = this.known();
    if (known) {
      this.api.account(known.key).then(
        (account) => (account ? this.open(account) : this.signOut()),
        (error: Error) => this.error.set(error.message),
      );
    }
    effect(() => {
      const mine = JSON.stringify(this.builds.mine());
      const remote = this.remote();
      untracked(() => {
        if (!this.known() || mine === remote) return;
        if (remote === null && mine === this.atStart) return;
        this.update({ synced: false });
        if (remote === null) return;
        this.saving = this.saving.then(() => this.save());
      });
    });
  }

  async signUp(name: string, password: string): Promise<void> {
    this.open(await this.api.signUp(name, await secretOf(name, password)));
    await this.linkWaiting();
  }

  /** For the Google account signed in: no password, it signs in with Google */
  async googleSignUp(name: string): Promise<void> {
    const token = this.googleWaiting();
    if (!token) throw new Error('Sign in with Google again.');
    this.open(await this.api.signUp(name, null, token));
    this.googleWaiting.set(null);
  }

  async signIn(name: string, password: string): Promise<void> {
    const account = await this.api.signIn(name, await secretOf(name, password));
    if (!account) throw new Error('Wrong nickname or password.');
    this.open(account);
    await this.linkWaiting();
  }

  /** The builds stay in this browser */
  signOut(): void {
    this.remote.set(null);
    this.error.set('');
    this.store(null);
  }

  /** Leaves the site, for its Builds page to open again with a verifier */
  async toGoogle(): Promise<void> {
    location.assign(await this.api.googleUrl(new URL('builds', document.baseURI).href));
  }

  /** Back from Google. False: no account is linked to it, the next one opened will be */
  async fromGoogle(verifier: string): Promise<boolean> {
    const token = await this.api.googleToken(verifier);
    const account = await this.api.googleAccount(token, this.known()?.key);
    if (account) this.open(account);
    else this.googleWaiting.set(token);
    return !!account;
  }

  private async linkWaiting(): Promise<void> {
    const token = this.googleWaiting();
    if (!token) return;
    this.googleWaiting.set(null);
    try {
      const account = await this.api.googleAccount(token, this.known()?.key);
      if (account) this.update({ google: account.google });
    } catch (error) {
      this.error.set(`Google is not linked: ${(error as Error).message}`);
    }
  }

  private open({ name, key, google, kept }: Account): void {
    const before = this.known();
    const synced = before?.key === key && before.synced;
    this.store({ name, key, google, synced });
    this.error.set('');
    // What was changed here without reaching the account is added to it
    if (synced) this.builds.restore(kept);
    else this.builds.merge(kept);
    this.remote.set(JSON.stringify(kept));
    if (JSON.stringify(this.builds.mine()) === this.remote()) this.update({ synced: true });
  }

  // shortcut: with two browsers open at once the last change wins, merge on the server if it bothers
  private async save(): Promise<void> {
    const known = this.known();
    const builds = this.builds.mine();
    const sent = JSON.stringify(builds);
    if (!known || this.remote() === null || sent === this.remote()) return;
    try {
      const account = await this.api.account(known.key, builds);
      if (this.known()?.key !== known.key) return;
      if (!account) return this.signOut();
      this.error.set('');
      this.remote.set(sent);
      this.update({ synced: JSON.stringify(this.builds.mine()) === sent });
    } catch (error) {
      this.error.set((error as Error).message);
    }
  }

  private update(changes: Partial<Known>): void {
    const known = this.known();
    if (known) this.store({ ...known, ...changes });
  }

  private store(known: Known | null): void {
    this.known.set(known);
    try {
      if (known) localStorage.setItem(STORAGE_KEY, JSON.stringify(known));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage unavailable: only for this visit
    }
  }
}
