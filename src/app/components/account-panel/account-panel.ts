import { Component, computed, inject, input, type OnInit, output, signal } from '@angular/core';
import { LIMITS, textProblem } from '../../shared/shared-builds';
import { AccountState } from '../../states/account';
import { BuildPoster } from '../../states/build-poster';
import { SaveEditorSession } from '../../states/save-editor-session';

const PASSWORD_MIN = 8;

/** Claims a nickname, signs in, and links Google to get back in without the password */
@Component({
  selector: 'app-account-panel',
  template: `
    <div class="fields">
      @if (state.account(); as account) {
        <h2 class="accent-title">{{ account.name }}</h2>
        @if (account.google) {
          <p class="hint">Google is linked: you can sign in with it, even without your password.</p>
        } @else {
          <p class="hint">
            Link Google to be sure to get back in: a lost password cannot be recovered without it.
          </p>
        }
      } @else {
        <h2 class="accent-title">Your account</h2>
        <p class="hint">
          Optional: it makes a nickname yours and keeps your builds safe. No email needed.
        </p>
        <div class="modes" role="group" aria-label="New account or not">
          @for (mode of modes; track mode.creating) {
            <button
              type="button"
              [attr.aria-pressed]="creating() === mode.creating"
              (click)="creating.set(mode.creating)"
            >
              {{ mode.label }}
            </button>
          }
        </div>
        <form id="account-form" class="fields" (submit)="$event.preventDefault(); enter()">
          <label>
            Nickname
            <input
              class="text-input"
              name="username"
              autocomplete="username"
              [maxLength]="limits.author[1]"
              [value]="name()"
              (input)="name.set($any($event.target).value)"
            />
          </label>
          @if (!withGoogle()) {
            <label>
              Password
              <input
                class="text-input"
                name="password"
                type="password"
                [autocomplete]="creating() ? 'new-password' : 'current-password'"
                [value]="password()"
                (input)="password.set($any($event.target).value)"
              />
            </label>
          }
        </form>
        <p class="hint">
          {{
            withGoogle()
              ? 'No password: you sign in with Google. Your nickname is public on the builds you post: do not use your real name.'
              : creating()
                ? 'At least ' +
                  passwordMin +
                  ' characters. Your nickname is public on the builds you post: do not use your real name.'
                : 'Password lost? Sign in with Google, if you linked it.'
          }}
        </p>
      }
      @if (!state.account()?.google && !state.googleWaiting()) {
        <button
          type="button"
          class="google"
          [disabled]="busy() || session.hasChanges()"
          (click)="google()"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M21.5 12.2c0-.7-.1-1.3-.2-1.9H12v3.7h5.3a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.8 3-4.3 3-7.3Z"
              fill="#4285f4"
            />
            <path
              d="M12 22c2.7 0 5-.9 6.6-2.5L15.4 17a6 6 0 0 1-9-3.2H3.1v2.6A10 10 0 0 0 12 22Z"
              fill="#34a853"
            />
            <path d="M6.4 13.9a6 6 0 0 1 0-3.8V7.5H3.1a10 10 0 0 0 0 9l3.3-2.6Z" fill="#fbbc05" />
            <path
              d="M12 5.9c1.5 0 2.8.5 3.9 1.5l2.8-2.8A10 10 0 0 0 3.1 7.5l3.3 2.6A6 6 0 0 1 12 5.9Z"
              fill="#ea4335"
            />
          </svg>
          {{ state.account() ? 'Link Google' : 'Sign in with Google' }}
        </button>
        <p class="hint">
          {{
            session.hasChanges()
              ? 'Google opens in place of the site: save or download your changes of the Save Editor first.'
              : 'Your name, email and picture on Google go to the database of the site, only to recognise you. They are never shown.'
          }}
        </p>
      }
      <p class="status" role="status" [class.error]="problem() || state.error()">
        {{ problem() || state.error() || status() }}
      </p>
      <div class="answers">
        @if (state.account()) {
          <button type="button" (click)="leave()">Sign out</button>
        } @else {
          <button type="button" (click)="closed.emit()">Cancel</button>
          <button type="submit" form="account-form" class="post" [disabled]="busy()">
            {{ busy() ? 'One moment…' : creating() ? 'Create my account' : 'Sign in' }}
          </button>
        }
      </div>
    </div>
  `,
  styleUrls: ['../build-form/build-form.scss', './account-panel.scss'],
  host: { class: 'card', '(keydown.escape)': 'closed.emit()' },
})
export class AccountPanel implements OnInit {
  protected readonly state = inject(AccountState);
  protected readonly session = inject(SaveEditorSession);
  private readonly poster = inject(BuildPoster);
  /** What Google gave back in the address of the page, or why it did not */
  readonly verifier = input<string | null>(null);
  readonly failed = input(false);
  readonly closed = output<void>();

  protected readonly limits = LIMITS;
  protected readonly passwordMin = PASSWORD_MIN;
  protected readonly modes = [
    { label: 'New account', creating: true },
    { label: 'Sign in', creating: false },
  ];
  protected readonly creating = signal(true);
  protected readonly name = signal(this.poster.author());
  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly status = signal('');
  protected readonly problem = signal('');
  /** The account made is for the Google account just signed in */
  protected readonly withGoogle = computed(() => this.creating() && !!this.state.googleWaiting());

  ngOnInit(): void {
    if (this.failed()) this.problem.set('Google did not sign you in. Try again.');
    const verifier = this.verifier();
    if (!verifier) return;
    void this.run(async () => {
      if (await this.state.fromGoogle(verifier)) return 'Signed in with Google.';
      return 'No account is linked to this Google account yet: pick your nickname, or sign in to link it.';
    });
  }

  protected enter(): void {
    const name = this.name().trim();
    const password = this.password();
    const wrongName = textProblem('author', name);
    if (wrongName) return this.problem.set(`Nickname: ${wrongName}`);
    if (this.withGoogle()) {
      return void this.run(async () => {
        await this.state.googleSignUp(name);
        const made = this.state.account()?.name === name;
        return made ? 'Your account is ready.' : 'This Google account already had one: signed in.';
      });
    }
    if (password.length < PASSWORD_MIN) {
      return this.problem.set(`Password: at least ${PASSWORD_MIN} characters.`);
    }
    void this.run(async () => {
      if (this.creating()) await this.state.signUp(name, password);
      else await this.state.signIn(name, password);
      this.password.set('');
      return this.creating() ? 'Your account is ready.' : 'Welcome back!';
    });
  }

  protected google(): void {
    void this.run(async () => {
      await this.state.toGoogle();
      return 'Opening Google…';
    });
  }

  protected leave(): void {
    this.state.signOut();
    this.creating.set(false);
    this.status.set('Signed out. Your builds are still in this browser.');
  }

  private async run(action: () => Promise<string>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.problem.set('');
    this.status.set('');
    try {
      this.status.set(await action());
    } catch (error) {
      this.problem.set((error as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
