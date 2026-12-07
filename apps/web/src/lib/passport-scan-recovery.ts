import type { PassportFields } from './passport-mrz';

export class ImageDecodeError extends Error {}

export async function readWithRecovery(
  signal: AbortSignal,
  read: (adaptive: boolean, limitMs: number) => Promise<PassportFields | null>,
  onRetry: () => void,
) {
  signal.throwIfAborted();
  let adaptive = false;
  try {
    const result = await read(false, 30_000);
    if (result) return result;
    adaptive = true;
  } catch (error) {
    if (error instanceof ImageDecodeError) throw error;
  }
  signal.throwIfAborted();
  onRetry();
  return read(adaptive, 60_000);
}
