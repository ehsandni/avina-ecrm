// Include historical 2026 examples and new database timestamps, with room
// for next-day posting and the Tehran date boundary during a test run.
export const fixtureEnd = new Date(
  Math.max(Date.UTC(2026, 11, 31), Date.now() + 7 * 86400000),
)
  .toISOString()
  .slice(0, 10);
