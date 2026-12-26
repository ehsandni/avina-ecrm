// Match the API after trimming. The browser counts leading and trailing spaces.
export function requestTextWarning(subject: string, description: string) {
  if (subject.trim().length < 3)
    return 'موضوع درخواست را با حداقل ۳ نویسه وارد کنید.';
  if (description.trim().length < 3)
    return 'شرح درخواست را با حداقل ۳ نویسه وارد کنید.';
}
