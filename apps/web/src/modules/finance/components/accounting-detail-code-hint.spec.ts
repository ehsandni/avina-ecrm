import type { KeyboardEvent } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { detailCodeHint } from './accounting-detail-code-hint';

function keyDown(
  value = '',
  overrides: Partial<KeyboardEvent<HTMLInputElement>> = {},
) {
  return {
    key: 'Tab',
    currentTarget: { value },
    preventDefault: vi.fn(),
    ...overrides,
  } as KeyboardEvent<HTMLInputElement>;
}

describe('accounting detail code hint', () => {
  it('accepts the visible placeholder with one Tab and keeps normal focus movement', () => {
    const accept = vi.fn();
    const hint = detailCodeHint('20000005', accept);
    expect(hint.placeholder).toBe('20000005');
    expect(accept).not.toHaveBeenCalled();
    const event = keyDown();
    hint.onKeyDown(event);
    expect(accept).toHaveBeenCalledExactlyOnceWith(hint.placeholder);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('leaves manual input and modified or unrelated keys alone', () => {
    const accept = vi.fn();
    const hint = detailCodeHint('20000005', accept);
    hint.onKeyDown(keyDown('20000008'));
    for (const modifiers of [
      { shiftKey: true },
      { ctrlKey: true },
      { metaKey: true },
      { altKey: true },
      { defaultPrevented: true },
      { key: 'Enter' },
    ])
      hint.onKeyDown(keyDown('', modifiers));
    expect(accept).not.toHaveBeenCalled();
  });

  it('does nothing without an available suggestion', () => {
    const accept = vi.fn();
    const hint = detailCodeHint(null, accept);
    expect(hint.placeholder).toBe('');
    hint.onKeyDown(keyDown());
    expect(accept).not.toHaveBeenCalled();
  });
});
