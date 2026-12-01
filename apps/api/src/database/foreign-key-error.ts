function errorRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

export function isForeignKeyDependencyError(error: unknown): boolean {
  const failure = errorRecord(error);
  if (failure?.code === 'P2003') return true;
  if (failure?.code !== 'P2039') return false;
  const adapter = errorRecord(errorRecord(failure.meta)?.driverAdapterError);
  const cause = errorRecord(adapter?.cause);
  // PostgreSQL RESTRICT can reach Prisma's driver adapter as SQLSTATE 23001
  // rather than the standard P2003 FK error. Do not mask other adapter failures.
  return (
    cause?.kind === 'postgres' &&
    (cause.originalCode === '23001' || cause.originalCode === '23503')
  );
}
