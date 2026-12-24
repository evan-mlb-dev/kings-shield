import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

interface NavTab {
  path: string;
  label: string;
  /** Label on phones */
  short: string;
  /** Without a tab on phones: in the More menu */
  more?: true;
  icon: 'team' | 'chart' | 'dex' | 'link' | 'edit' | 'builds' | 'calc';
}

@Component({
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive],
  selector: 'app-main-nav',
  styleUrl: './main-nav.scss',
  templateUrl: './main-nav.html',
  host: {
    '(document:click)': 'closeOutside($event)',
    '(keydown.escape)': 'open.set(false)',
  },
})
export class MainNav {
  protected readonly tabs: readonly NavTab[] = [
    { path: '/team-building', label: 'Team Building', short: 'Team', icon: 'team' },
    { path: '/dex', label: 'Dex', short: 'Dex', icon: 'dex' },
    { path: '/save-editor', label: 'Save Editor', short: 'Editor', icon: 'edit' },
    { path: '/calc', label: 'Calc', short: 'Calc', icon: 'calc' },
    { path: '/builds', label: 'Builds', short: 'Builds', icon: 'builds' },
    { path: '/type-chart', label: 'Type Chart', short: 'Types', icon: 'chart', more: true },
    { path: '/soul-link', label: 'Soul Link', short: 'Soul Link', icon: 'link', more: true },
  ];
  protected readonly others = this.tabs.filter((tab) => tab.more);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly open = signal(false);
  /** Everywhere but on its button: a page of the menu closes it too */
  protected closeOutside(event: Event): void {
    const button = this.host.nativeElement.querySelector('.more > button');
    if (!button?.contains(event.target as Node)) this.open.set(false);
  }
}
