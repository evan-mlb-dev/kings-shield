import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { BuildsApi } from '../../services/builds-api';
import { BuildPoster } from '../../states/build-poster';

/** What each download does with the builds of the team: kept, posted, both or nothing */
@Component({
  selector: 'app-build-options',
  template: `
    <button
      #trigger
      type="button"
      class="trigger"
      aria-controls="build-options"
      [attr.aria-expanded]="open()"
      title="What each download does with the builds of your team"
      (click)="toggle()"
    >
      <span class="dot" [class.on]="poster.saving() || poster.posting()" aria-hidden="true"></span>
      Auto builds
    </button>
    @if (open()) {
      <div
        id="build-options"
        class="popup"
        [class.to-left]="toLeft()"
        role="group"
        aria-labelledby="build-options-title"
      >
        <p id="build-options-title" class="heading">On each download, for your team</p>
        <button
          type="button"
          role="switch"
          [attr.aria-checked]="poster.saving()"
          (click)="poster.toggle('saving')"
        >
          <span class="track" aria-hidden="true"></span>
          <span>
            Save my builds
            <small>In "My builds", and in your account if you have one.</small>
          </span>
        </button>
        <button
          type="button"
          role="switch"
          [attr.aria-checked]="poster.posting()"
          [disabled]="!buildsOpen"
          (click)="poster.toggle('posting')"
        >
          <span class="track" aria-hidden="true"></span>
          <span>
            Post my builds
            <small>On the Builds page as {{ poster.author() }}, for everyone to see.</small>
          </span>
        </button>
        <p class="note">
          They replace those you had for the same Pokémon at the same level cap. In "My builds",
          those with your own title or note stay.
        </p>
      </div>
    }
  `,
  styleUrl: './build-options.scss',
  host: {
    '(keydown.escape)': 'close()',
    '(document:mousedown)': 'onDocumentClick($event)',
  },
})
export class BuildOptions {
  protected readonly poster = inject(BuildPoster);
  protected readonly buildsOpen = inject(BuildsApi).open;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  protected readonly open = signal(false);

  /** Opens towards the side with the most room: the toolbar wraps, the button can be anywhere */
  protected readonly toLeft = signal(false);

  protected toggle(): void {
    const { left } = this.host.nativeElement.getBoundingClientRect();
    this.toLeft.set(left > document.documentElement.clientWidth / 2);
    this.open.update((open) => !open);
  }

  protected close(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.trigger().nativeElement.focus();
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
