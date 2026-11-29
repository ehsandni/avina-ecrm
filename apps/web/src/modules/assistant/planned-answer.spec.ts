import { expect, it } from 'vitest';
import { summarizeParts, type AnswerPart } from './planned-answer';

it('shows every supplied contract number and status in the visible chat response', () => {
  const rows = Array.from({ length: 18 }, (_, i) => `C-${i + 1} | تأییدشده`);
  const part: AnswerPart = {
    question: 'شماره و وضعیت قراردادها چیست؟',
    status: 'answer',
    text: ['فهرست قراردادها', ...rows].join('\n'),
    links: [],
    source: 'sales',
  };
  expect(summarizeParts([part])).toEqual(part.text);
  const guide = { ...part, source: '/assistant-guides/sales' };
  expect(summarizeParts([guide])).toEqual(
    ['فهرست قراردادها', ...rows.slice(0, 3), '…'].join('\n'),
  );
});
