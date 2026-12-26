// UI-only marker on a single RequestInit. It survives locale and session retries,
// is never sent as a header or payload, and cannot mute unrelated requests.
const handledByForm = Symbol('handledByForm');
export const formFeedback = { [handledByForm]: true };

export function hasFormFeedback(init?: RequestInit) {
  return !!init && handledByForm in init;
}
