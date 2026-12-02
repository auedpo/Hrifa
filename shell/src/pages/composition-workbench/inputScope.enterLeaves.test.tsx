import { userEvent } from '@test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installEnterLeavesField } from './inputScope';

let host: HTMLDivElement;
let handle: { terminate(): void };

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  handle = installEnterLeavesField(window);
});

afterEach(() => {
  handle.terminate();
  host.remove();
});

function mount(html: string): HTMLElement {
  host.innerHTML = html;
  const field = host.firstElementChild as HTMLElement;
  field.focus();
  return field;
}

const wait = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('installEnterLeavesField (fixes-2 M13)', () => {
  it('Enter in a text input leaves it', async () => {
    const field = mount('<input type="text" />');
    await userEvent.keyboard('{Enter}');
    await wait();
    expect(document.activeElement).not.toBe(field);
  });

  it('Escape in a text input leaves it', async () => {
    const field = mount('<input type="text" />');
    await userEvent.keyboard('{Escape}');
    await wait();
    expect(document.activeElement).not.toBe(field);
  });

  it('a textarea keeps focus on Enter', async () => {
    const field = mount('<textarea></textarea>');
    await userEvent.keyboard('{Enter}');
    await wait();
    expect(document.activeElement).toBe(field);
  });

  it('data-keep-focus-on-enter keeps focus', async () => {
    const field = mount('<input type="text" data-keep-focus-on-enter />');
    await userEvent.keyboard('{Enter}');
    await wait();
    expect(document.activeElement).toBe(field);
  });

  it('a handler that stops propagation still leaves', async () => {
    const field = mount('<input type="text" />');
    field.addEventListener('keydown', (event) => event.stopPropagation());
    await userEvent.keyboard('{Enter}');
    await wait();
    expect(document.activeElement).not.toBe(field);
  });

  it('other keys do not leave', async () => {
    const field = mount('<input type="text" />');
    await userEvent.keyboard('a');
    await wait();
    expect(document.activeElement).toBe(field);
  });
});
