import { A11yModule } from '@angular/cdk/a11y';
import { Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { BuildsApi } from '../../services/builds-api';

/** The same limits are in database/feature-requests.sql */
const SHORTEST = 10;
const LONGEST = 500;
/** Also in the database */
const CATEGORIES = [
  { id: 'bug', label: 'Bug report' },
  { id: 'feature', label: 'New feature' },
  { id: 'data', label: 'Wrong game data' },
  { id: 'other', label: 'Other' },
];

/** A badge that opens a small anonymous form: an idea, an opinion or a bug */
@Component({
  selector: 'app-feedback',
  imports: [A11yModule],
  templateUrl: './feedback.html',
  styleUrl: './feedback.scss',
  host: { '(document:keydown.escape)': 'escape()' },
})
export class Feedback {
  protected readonly api = inject(BuildsApi);

  protected readonly categories = CATEGORIES;
  protected readonly longest = LONGEST;
  protected readonly open = signal(false);
  /** Kept when the form is closed before it is sent */
  protected readonly text = signal('');
  protected readonly category = signal('');
  protected readonly state = signal<'writing' | 'sending' | 'sent'>('writing');
  protected readonly error = signal('');
  protected readonly ready = computed(
    () => this.state() === 'writing' && !!this.category() && this.text().trim().length >= SHORTEST,
  );

  private readonly done = viewChild<ElementRef<HTMLButtonElement>>('done');
  /** The field that had the focus is gone once it is sent */
  private readonly focusOnSent = effect(() => this.done()?.nativeElement.focus());

  protected show(): void {
    if (this.state() === 'sent') this.state.set('writing');
    this.error.set('');
    this.open.set(true);
  }

  /** Closes the list of categories first, when it is open */
  protected escape(): void {
    const listOpen =
      CSS.supports?.('selector(:open)') && document.querySelector('#feedback-category:open');
    if (!listOpen) this.close();
  }

  protected close(): void {
    this.open.set(false);
  }

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.ready()) return;
    this.state.set('sending');
    this.error.set('');
    try {
      await this.api.sendFeedback(this.category(), this.text().trim());
      this.text.set('');
      this.category.set('');
      this.state.set('sent');
    } catch (error) {
      this.error.set((error as Error).message);
      this.state.set('writing');
    }
  }
}
