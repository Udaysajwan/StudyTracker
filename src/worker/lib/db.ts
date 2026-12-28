export async function ensureUserRow(
  db: D1Database,
  userId: string,
  isGuest: boolean,
): Promise<boolean> {
  const result = await db
    .prepare("INSERT OR IGNORE INTO users (id, is_guest) VALUES (?, ?)")
    .bind(userId, isGuest ? 1 : 0)
    .run();

  return (result.meta.changes ?? 0) > 0;
}

export async function queryAll<T>(
  db: D1Database,
  sql: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const stmt = db.prepare(sql);
  const bound = params.length > 0 ? stmt.bind(...params) : stmt;
  const result = await bound.all<T>();
  return result.results ?? [];
}

export async function queryFirst<T>(
  db: D1Database,
  sql: string,
  params: readonly unknown[] = [],
): Promise<T | null> {
  const stmt = db.prepare(sql);
  const bound = params.length > 0 ? stmt.bind(...params) : stmt;
  const result = await bound.first<T>();
  return result ?? null;
}

export async function execute(
  db: D1Database,
  sql: string,
  params: readonly unknown[] = [],
): Promise<D1Result> {
  const stmt = db.prepare(sql);
  const bound = params.length > 0 ? stmt.bind(...params) : stmt;
  return bound.run();
}

export function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) {
    throw new RangeError(`Invalid chunkSize: ${chunkSize}`);
  }
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}
