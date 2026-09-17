import { TestBed } from '@angular/core/testing';
import { BuildsApi } from '../../services/builds-api';
import { Feedback } from './feedback';

describe('Feedback', () => {
  const sendFeedback = vi.fn<(category: string, text: string) => Promise<void>>();
  const start = async () => {
    sendFeedback.mockReset().mockResolvedValue();
    const api = { open: true, sendFeedback };
    TestBed.configureTestingModule({ providers: [{ provide: BuildsApi, useValue: api }] });
    const fixture = TestBed.createComponent(Feedback);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const click = async (selector: string) => {
      page.querySelector<HTMLButtonElement>(selector)!.click();
      await fixture.whenStable();
    };
    const choose = async (category: string) => {
      const field = page.querySelector('select')!;
      field.value = category;
      field.dispatchEvent(new Event('change'));
      await fixture.whenStable();
    };
    const write = async (text: string) => {
      const field = page.querySelector('textarea')!;
      field.value = text;
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    await click('.badge');
    return { page, click, choose, write };
  };

  it('sends the category and the text, once there are both', async () => {
    const { page, click, choose, write } = await start();
    const disabled = () => page.querySelector<HTMLButtonElement>('.send')!.disabled;
    await write('  A dark theme, please ');
    expect(disabled()).toBe(true);
    await choose('feature');
    expect(disabled()).toBe(false);
    await write('   short    ');
    expect(disabled()).toBe(true);
    await write('  A dark theme, please ');
    await click('.send');
    expect(sendFeedback.mock.calls).toEqual([['feature', 'A dark theme, please']]);
    expect(page.textContent).toContain('Thank you');
    await click('.send');
    expect(page.querySelector('.dialog')).toBeNull();
    await click('.badge');
    expect(page.querySelector('textarea')!.value).toBe('');
    expect(page.querySelector('select')!.value).toBe('');
  });

  it('keeps the text when it could not be sent', async () => {
    const { page, click, choose, write } = await start();
    sendFeedback.mockRejectedValue(new Error('Try again later.'));
    await choose('bug');
    await write('A dark theme, please');
    await click('.send');
    expect(page.querySelector('.error')!.textContent).toBe('Try again later.');
    await click('.cancel');
    await click('.badge');
    expect(page.querySelector('textarea')!.value).toBe('A dark theme, please');
    expect(page.querySelector('select')!.value).toBe('bug');
    expect(page.querySelector('.error')!.textContent).toBe('');
  });
});
