import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

interface NavTab {
  path: string;
  label: string;
  /** Label on phones */
  short: string;
  icon: 'team' | 'chart' | 'dex' | 'link' | 'edit';
}

@Component({
  imports: [RouterLink, RouterLinkActive],
  selector: 'app-main-nav',
  styleUrl: './main-nav.scss',
  templateUrl: './main-nav.html',
})
export class MainNav {
  protected readonly tabs: readonly NavTab[] = [
    { path: '/team-building', label: 'Team Building', short: 'Team', icon: 'team' },
    { path: '/type-chart', label: 'Type Chart', short: 'Types', icon: 'chart' },
    { path: '/save-editor', label: 'Save Editor', short: 'Editor', icon: 'edit' },
    { path: '/dex', label: 'Dex', short: 'Dex', icon: 'dex' },
    { path: '/soul-link', label: 'Soul Link', short: 'Soul Link', icon: 'link' },
  ];
}
