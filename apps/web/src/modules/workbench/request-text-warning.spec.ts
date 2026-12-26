import { expect, it } from 'vitest';
import { requestTextWarning } from './request-text-warning';

it.each([
  ['', '', 'موضوع'],
  ['     ', 'شرح', 'موضوع'],
  [' اب  ', 'شرح', 'موضوع'],
  ['پیام', '', 'شرح'],
  ['درخواست مساعده', '  \n  ', 'شرح'],
  ['پیام', ' اب  ', 'شرح'],
])(
  'identifies the first incomplete field in %j and %j',
  (subject, description, field) => {
    expect(requestTextWarning(subject, description)).toBe(
      `${field} درخواست را با حداقل ۳ نویسه وارد کنید.`,
    );
  },
);

it('allows three characters in each trimmed field', () => {
  expect(requestTextWarning('  متن ', ' شرح\n')).toBeUndefined();
});
