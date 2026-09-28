import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

/** The pages of the Soul Link tab, under their own tabs */
@Component({
  selector: 'app-soul-link-tabs',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <nav class="tabs" aria-label="Soul Link">
      @for (tab of tabs; track tab.path) {
        <a
          [routerLink]="tab.path"
          routerLinkActive="active"
          ariaCurrentWhenActive="page"
          [routerLinkActiveOptions]="{ exact: true }"
          >{{ tab.label }}</a
        >
      }
    </nav>
    <router-outlet />
  `,
  styles: `
    .tabs {
      display: flex;
      gap: 4px;
      width: fit-content;
      padding: 4px;
      margin: 16px auto 0;
      font-size: 0.75rem;
      background: rgb(0 0 0 / 25%);
      border: 1px solid rgb(255 255 255 / 8%);
      border-radius: 10px;
    }

    a {
      min-width: 110px;
      padding: 6px 14px;
      text-align: center;
      border-radius: 7px;
      opacity: 0.65;

      &:hover {
        background: rgb(255 255 255 / 6%);
        opacity: 1;
      }

      &.active {
        background: rgb(var(--primary-rgb) / 25%);
        opacity: 1;
      }

      &:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: 2px;
      }
    }
  `,
})
export class SoulLinkTabs {
  protected readonly tabs = [
    { path: '/soul-link', label: 'Run' },
    { path: '/soul-link/history', label: 'History' },
  ];
}
