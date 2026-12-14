import { HEALTH_STATUS_OK, type HealthResponse } from '@nora/contracts';

type ProbeOutcome =
  | { kind: 'ready' | 'http-error' | 'unexpected-response'; status: number }
  | { kind: 'timeout' | 'network-error' };

export async function checkApi(endpoint: string, signal: AbortSignal) {
  const started = performance.now();
  const timeout = AbortSignal.timeout(8_000);
  const result = (outcome: ProbeOutcome) => ({
    ...outcome,
    checkedAt: new Date().toISOString(),
    elapsedMs: Math.round(performance.now() - started),
  });

  try {
    const response = await fetch(endpoint, {
      cache: 'no-store',
      signal: AbortSignal.any([signal, timeout]),
    });
    if (!response.ok)
      return result({ kind: 'http-error', status: response.status });
    let payload: Partial<HealthResponse> | null;
    try {
      payload = (await response.json()) as Partial<HealthResponse> | null;
    } catch (error) {
      if (signal.aborted || timeout.aborted) throw error;
      return result({ kind: 'unexpected-response', status: response.status });
    }
    return result({
      kind:
        payload?.data?.service === 'api' &&
        payload.data.status === HEALTH_STATUS_OK
          ? 'ready'
          : 'unexpected-response',
      status: response.status,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    return result({ kind: timeout.aborted ? 'timeout' : 'network-error' });
  }
}
