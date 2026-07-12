import { Component } from '@angular/core';

/** Builds shared by the players: only announced for now */
@Component({
  selector: 'app-builds-page',
  template: `
    <section class="builds-page">
      <header class="page-head">
        <h1>Builds</h1>
        <p class="subtitle">Builds shared by the community, restricted or unrestricted.</p>
      </header>
      <p class="soon">Coming soon</p>
    </section>
  `,
  styleUrl: './builds.scss',
})
export class BuildsPage {}
