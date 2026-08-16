import { Component, computed, inject, input, output, signal } from '@angular/core';
import { BuildVotes, type Vote } from '../../states/build-votes';
import { approvalOf, type ListedBuild, scoreOf } from '../../states/builds';

/** Up and down votes of a build of the community; nothing for the others */
@Component({
  selector: 'app-build-votes',
  template: `
    @if (shown().online; as build) {
      <div class="votes" role="group" aria-label="Votes">
        @for (way of ways; track way.value) {
          <button
            type="button"
            [class]="way.name"
            [attr.aria-label]="way.label"
            [attr.aria-pressed]="vote() === way.value"
            [title]="shown().mine ? 'You cannot vote for your own build' : way.label"
            [disabled]="shown().mine || sending()"
            (click)="pick(build.id, way.value)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="way.icon" /></svg>
          </button>
          @if ($first) {
            <output
              [class.up]="vote() === 1"
              [class.down]="vote() === -1"
              [title]="(build.upvotes ?? 0) + ' up, ' + (build.downvotes ?? 0) + ' down'"
              >{{ score() }}</output
            >
          }
        }
      </div>
      <p>{{ approval() }}</p>
    }
  `,
  styleUrl: './build-votes.scss',
})
export class BuildVotesComponent {
  private readonly votes = inject(BuildVotes);
  readonly shown = input.required<ListedBuild>();
  /** Why the vote does not count */
  readonly failed = output<string>();

  protected readonly ways = [
    { name: 'up', label: 'Upvote', value: 1, icon: 'M12 5l8 11H4z' },
    { name: 'down', label: 'Downvote', value: -1, icon: 'M12 19L4 8h16z' },
  ] as const;
  /** Ups minus downs */
  protected readonly score = computed(() => scoreOf(this.shown().online));
  protected readonly approval = computed(() => approvalOf(this.shown().online));
  protected readonly vote = computed(() => this.votes.of(this.shown().online?.id ?? 0));
  protected readonly sending = signal(false);

  /** The same again takes it back */
  protected async pick(id: number, value: Vote): Promise<void> {
    this.sending.set(true);
    try {
      await this.votes.vote(id, this.vote() === value ? 0 : value);
    } catch (error) {
      this.failed.emit((error as Error).message);
    } finally {
      this.sending.set(false);
    }
  }
}
