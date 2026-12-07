// ICAO 9303 Part 4, TD3 passports. Nationality and names have no check digit.
function matchesDigit(value: string, digit: string) {
  const weights = [7, 3, 1] as const;
  const total = [...value].reduce(
    (sum, char, index) =>
      sum + (char === '<' ? 0 : parseInt(char, 36)) * weights[index % 3]!,
    0,
  );
  return String(total % 10) === digit;
}

function passportDate(value: string, birth: boolean, today: Date) {
  const year = today.getUTCFullYear();
  let fullYear = Math.floor(year / 100) * 100 + Number(value.slice(0, 2));
  if (!birth && fullYear < year - 50) fullYear += 100;
  const suffix = '-' + value.slice(2, 4) + '-' + value.slice(4);
  if (
    birth
      ? String(fullYear) + suffix > today.toISOString().slice(0, 10)
      : fullYear > year + 50
  )
    fullYear -= 100;
  const iso = String(fullYear) + suffix;
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso)
    ? iso
    : '';
}

export function parsePassport(text: string, today = new Date()) {
  const lines = text
    .toUpperCase()
    .split(/\r?\n/)
    .map((line) => line.replace(/\s/g, ''))
    .filter(Boolean);
  for (let i = 1; i < lines.length; i++) {
    const names = /^P[A-Z<]([A-Z<]{3})([A-Z]+(?:<[A-Z]+)*)<<([A-Z<]+)$/.exec(
      lines[i - 1]!,
    );
    const line = lines[i]!;
    if (
      !names ||
      lines[i - 1]!.length > 44 ||
      !/^[A-Z0-9<]{9}\d[A-Z<]{3}\d{7}[MF<]\d{7}[A-Z0-9<]{14}[\d<]\d$/.test(line)
    )
      continue;
    if (
      !matchesDigit(line.slice(0, 9), line[9]!) ||
      !matchesDigit(line.slice(13, 19), line[19]!) ||
      !matchesDigit(line.slice(21, 27), line[27]!) ||
      (line[42] !== '<' && !matchesDigit(line.slice(28, 42), line[42]!)) ||
      !matchesDigit(
        line.slice(0, 10) + line.slice(13, 20) + line.slice(21, 43),
        line[43]!,
      )
    )
      continue;
    const birthDate = passportDate(line.slice(13, 19), true, today);
    const passportExpiryDate = passportDate(line.slice(21, 27), false, today);
    if (!birthDate || !passportExpiryDate || passportExpiryDate < birthDate)
      continue;
    const gender: 'female' | 'male' | '' =
      line[20] === 'F' ? 'female' : line[20] === 'M' ? 'male' : '';
    const code = (raw: string) =>
      raw === 'D<<' ? 'DEU' : raw.replace(/</g, '');
    return {
      passportNumber: line.slice(0, 9).replace(/<+$/, ''),
      passportLastName: names[2]!.replace(/</g, ' '),
      passportFirstName: names[3]!.replace(/<+/g, ' ').trim(),
      nationalityCode: code(line.slice(10, 13)),
      passportIssuingCountryCode: code(names[1]!),
      gender,
      birthDate,
      passportExpiryDate,
    };
  }
  return null;
}
export type PassportFields = NonNullable<ReturnType<typeof parsePassport>>;
