import type { KeyboardEvent } from 'react';

export function detailCodeHint(
  code: string | null,
  accept: (code: string) => void,
) {
  return {
    placeholder: code ?? '',
    onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
      if (
        code &&
        !event.currentTarget.value &&
        event.key === 'Tab' &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.defaultPrevented
      ) {
        // Keep native Tab navigation to the next field.
        accept(code);
      }
    },
  };
}
