import { SQL } from 'bun';
import { and, eq, lt, notExists } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sql';
import { games, schema, subjects } from '../db/schema';

export { games, schema, subjects } from '../db/schema';

let sqlClient: SQL | null = null;
type Database = ReturnType<typeof createDrizzleClient>;
let drizzleClient: Database | null = null;

export function getDatabaseUrl() {
  const url = String(process.env.DATABASE_URL || '').trim();
  if (!url) throw new Error('DATABASE_URL is required for PostgreSQL database connection');
  return url;
}

function getSqlClient() {
  if (!sqlClient) sqlClient = new SQL(getDatabaseUrl());
  return sqlClient;
}

function createDrizzleClient() {
  return drizzle({ client: getSqlClient(), schema });
}

function getDb(): Database {
  if (!drizzleClient) drizzleClient = createDrizzleClient();
  return drizzleClient;
}

export const db = new Proxy(
  {},
  {
    get(_target, prop) {
      const value = getDb()[prop];
      return typeof value === 'function' ? value.bind(getDb()) : value;
    },
  },
) as ReturnType<typeof getDb>;

export async function cleanupExpiredSubjects(now = Date.now()) {
  await db
    .delete(subjects)
    .where(
      and(
        lt(subjects.expiresAt, now),
        notExists(db.select({ id: games.id }).from(games).where(eq(games.subjectId, subjects.id))),
      ),
    );
}
