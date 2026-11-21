import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { SaveBytesState } from '../states/save-bytes';
import { reopenPage } from './reopen-page';

describe('reopenPage', () => {
  const error = new TypeError('Failed to fetch dynamically imported module: chunk-abc.js');
  let view: Record<'fetch' | 'alert' | 'confirm', ReturnType<typeof vi.fn>> & {
    location: { assign: ReturnType<typeof vi.fn> };
  };
  const reopen = (e: unknown = error) =>
    TestBed.runInInjectionContext(() => reopenPage({ url: '/calc', error: e }));

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    view = {
      fetch: vi.fn().mockResolvedValue({}),
      alert: vi.fn(),
      confirm: vi.fn().mockReturnValue(false),
      location: { assign: vi.fn() },
    };
    const page = new Proxy(document, {
      get: (doc, key) => {
        if (key === 'defaultView') return view;
        const value = Reflect.get(doc, key);
        return typeof value === 'function' ? value.bind(doc) : value;
      },
    });
    TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: page }] });
  });

  it('opens the page again when its scripts are gone, once', async () => {
    await reopen();
    expect(view.location.assign).toHaveBeenCalledExactlyOnceWith('/calc');
    await reopen();
    expect(view.location.assign).toHaveBeenCalledTimes(1);
    expect(view.alert).toHaveBeenCalledTimes(1);
  });

  it('stays without a connection, on other errors, and when changes would be lost', async () => {
    view.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await reopen();
    expect(view.alert).toHaveBeenCalledTimes(1);
    await reopen(new Error('something else'));
    TestBed.inject(SaveBytesState).unsaved.set(true);
    await reopen();
    expect(view.confirm).toHaveBeenCalledTimes(1);
    expect(view.location.assign).not.toHaveBeenCalled();
  });
});
