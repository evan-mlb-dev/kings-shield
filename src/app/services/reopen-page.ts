import { DOCUMENT, LocationStrategy } from '@angular/common';
import { inject } from '@angular/core';
import type { NavigationError } from '@angular/router';
import { SaveBytesState } from '../states/save-bytes';
import { SoulLinkService } from '../states/soul-link';

const REOPENED_KEY = 'king_shield_reopened';
/** The same page failing again this soon: loading it once more would not help */
const SOON_MS = 30_000;

/** What Chrome, Firefox and Safari say of a script they could not get */
const NOT_LOADED = /dynamically imported module|importing a module script failed/i;

function reopenedJustNow(url: string): boolean {
  try {
    const [last, at] = JSON.parse(sessionStorage.getItem(REOPENED_KEY) ?? '[]');
    sessionStorage.setItem(REOPENED_KEY, JSON.stringify([url, Date.now()]));
    return last === url && Date.now() - at < SOON_MS;
  } catch {
    // Nothing would stop it from reloading for ever
    return true;
  }
}

/**
 * The scripts of a page are gone once another version of the site is online, and its tab would do
 * nothing: the page is then opened again from the server, with the new version
 */
export async function reopenPage({ url, error }: Pick<NavigationError, 'url' | 'error'>) {
  if (!NOT_LOADED.test(String((error as Error | undefined)?.message))) return;
  const view = inject(DOCUMENT).defaultView!;
  const page = inject(LocationStrategy).prepareExternalUrl(url);
  const unsaved = inject(SaveBytesState).unsaved() || !!inject(SoulLinkService).draft();
  try {
    // Not the copy the browser kept: it asks for the old scripts. Fails without a connection
    await view.fetch(page, { cache: 'reload' });
  } catch {
    view.alert('This page could not be loaded. Check your connection, then try again.');
    return;
  }
  if (
    unsaved &&
    !view.confirm(
      'A new version of the site is online: it has to reload to open this page. What you have not saved in the Save Editor, or the draft in progress, will be lost. Reload now?',
    )
  ) {
    return;
  }
  if (reopenedJustNow(page)) {
    view.alert('This page could not be loaded. Try again in a few minutes.');
    return;
  }
  view.location.assign(page);
}
