import { TestBed } from '@angular/core/testing';
import { PriorityMenu } from './priority-menu';

describe('PriorityMenu', () => {
  const touch = (type: string, touches: object[] = [{ clientX: 5, clientY: 5 }]) =>
    Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('opens on a long press, once, and not while scrolling', () => {
    const menu = TestBed.createComponent(PriorityMenu).componentInstance;
    const mon = document.body.appendChild(document.createElement('div'));
    let opened = 0;
    mon.addEventListener('contextmenu', (event) => {
      opened++;
      menu.open(event, 'key', 'Mudkip');
    });

    mon.dispatchEvent(touch('touchstart'));
    mon.dispatchEvent(touch('touchmove'));
    vi.advanceTimersByTime(1000);
    expect(opened).toBe(0);

    // The browser sends its own first
    mon.dispatchEvent(touch('touchstart'));
    mon.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    vi.advanceTimersByTime(1000);
    expect(opened).toBe(1);
    menu['close']();

    mon.dispatchEvent(touch('touchstart'));
    vi.advanceTimersByTime(1000);
    expect(opened).toBe(2);
    const end = touch('touchend', []);
    mon.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(true);
    mon.remove();
  });
});
