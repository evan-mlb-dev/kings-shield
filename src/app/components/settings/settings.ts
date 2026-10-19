import { A11yModule } from '@angular/cdk/a11y';
import { Component, inject, signal } from '@angular/core';
import { MovableSections } from '../../states/movable-sections';
import { THEMES, ThemeState } from '../../states/theme';

/** A gear that opens the settings of the site: its theme, and what the calc shows */
@Component({
  selector: 'app-settings',
  imports: [A11yModule],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
  host: { '(document:keydown.escape)': 'open.set(false)' },
})
export class Settings {
  protected readonly state = inject(ThemeState);
  protected readonly movable = inject(MovableSections);
  protected readonly themes = THEMES;
  protected readonly open = signal(false);
}
