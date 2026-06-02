import { migrate } from 'drizzle-orm/bun-sql/migrator';
import { resolve } from 'node:path';
import { db } from '../utils/db';

export async function migrateDb(migrationsFolder = resolve(process.cwd(), 'drizzle')) {
  await migrate(db, { migrationsFolder });
}

if (import.meta.main) await migrateDb();
