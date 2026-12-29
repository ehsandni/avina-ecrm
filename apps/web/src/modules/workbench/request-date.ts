export function tehranDay(offset = 0, now = Date.now()) {
  return new Date(now + 210 * 60000 + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}
