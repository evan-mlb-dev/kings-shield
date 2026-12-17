import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';

describe('Soul Link pages', () => {
  let harness: RouterTestingHarness;
  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    harness = await RouterTestingHarness.create();
  });
  const text = (selector: string) =>
    harness.fixture.nativeElement.querySelector(selector)?.textContent.trim();

  it('shows the run first, and the history beside it', async () => {
    await harness.navigateByUrl('/soul-link');
    expect(text('h1')).toBe('Soul Link');
    expect(text('.tabs .active')).toBe('Run');
    await harness.navigateByUrl('/soul-link/history');
    expect(text('h1')).toBe('History');
    expect(text('.tabs .active')).toBe('History');
  });

  it('still opens the old address of the history', async () => {
    await harness.navigateByUrl('/history');
    expect(TestBed.inject(Router).url).toBe('/soul-link/history');
  });
});
