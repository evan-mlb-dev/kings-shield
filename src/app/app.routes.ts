import { Routes } from '@angular/router';
import { TeamBuildingPage } from './pages/team-building/team-building';
import { HistoryPage } from './pages/history/history';
import { TypeChartPage } from './pages/type-chart/type-chart';
import { SoulLinkTabs } from './components/soul-link-tabs/soul-link-tabs';
import { SoulLinkPage } from './pages/soul-link/soul-link';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'team-building' },
  { path: 'team-building', component: TeamBuildingPage, title: "Team Building · King's Shield" },
  { path: 'type-chart', component: TypeChartPage, title: "Type Chart · King's Shield" },
  {
    path: 'dex',
    loadComponent: () => import('./pages/dex/dex').then((m) => m.DexPage),
    title: "Dex · King's Shield",
  },
  {
    path: 'calc',
    loadComponent: () => import('./pages/calc/calc').then((m) => m.CalcPage),
    title: "Calc · King's Shield",
  },
  {
    path: 'builds',
    loadComponent: () => import('./pages/builds/builds').then((m) => m.BuildsPage),
    title: "Builds · King's Shield",
  },
  {
    path: 'soul-link',
    component: SoulLinkTabs,
    children: [
      { path: '', pathMatch: 'full', component: SoulLinkPage, title: "Soul Link · King's Shield" },
      { path: 'history', component: HistoryPage, title: "History · King's Shield" },
    ],
  },
  {
    path: 'save-editor',
    loadComponent: () => import('./pages/save-editor/save-editor').then((m) => m.SaveEditorPage),
    title: "Save Editor · King's Shield",
  },
  { path: 'history', redirectTo: 'soul-link/history' },
  { path: '**', redirectTo: 'team-building' },
];
