import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { migrateDb } from '../server/db/migrate';
import { db, getDatabaseUrl, cleanupExpiredSubjects, games, subjects } from '../server/utils/db';

describe('database configuration', () => {
  test('uses PostgreSQL connection string from DATABASE_URL', () => {
    const oldDatabaseUrl = process.env.DATABASE_URL;
    const oldDbPath = process.env.DB_PATH;
    process.env.DATABASE_URL = 'postgres://anime_user:secret@example.com:5432/anime_guess';
    process.env.DB_PATH = '/tmp/should-not-be-used.sqlite';

    try {
      expect(getDatabaseUrl()).toBe('postgres://anime_user:secret@example.com:5432/anime_guess');
    } finally {
      if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = oldDatabaseUrl;
      if (oldDbPath === undefined) delete process.env.DB_PATH;
      else process.env.DB_PATH = oldDbPath;
    }
  });

  test('requires DATABASE_URL instead of falling back to a local database', () => {
    const oldDatabaseUrl = process.env.DATABASE_URL;
    const oldDbPath = process.env.DB_PATH;
    delete process.env.DATABASE_URL;
    process.env.DB_PATH = '/tmp/legacy-local.sqlite';

    try {
      expect(() => getDatabaseUrl()).toThrow('DATABASE_URL');
    } finally {
      if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = oldDatabaseUrl;
      if (oldDbPath === undefined) delete process.env.DB_PATH;
      else process.env.DB_PATH = oldDbPath;
    }
  });

  const pgTest = process.env.DATABASE_URL ? test : test.skip;

  pgTest('stores millisecond timestamps in PostgreSQL without integer overflow', async () => {
    await migrateDb();
    const id = 900_000_000 + Math.floor(Math.random() * 10_000_000);
    const now = Date.now();

    await db
      .insert(subjects)
      .values({
        id,
        payload: JSON.stringify({ id, name: 'timestamp-test' }),
        relatedIds: '[]',
        fetchedAt: now,
        expiresAt: now + 1000,
      })
      .onConflictDoUpdate({
        target: subjects.id,
        set: { fetchedAt: now, expiresAt: now + 1000 },
      });
    const rows = await db
      .select({ fetchedAt: subjects.fetchedAt, expiresAt: subjects.expiresAt })
      .from(subjects)
      .where(eq(subjects.id, id))
      .limit(1);
    await db.delete(subjects).where(eq(subjects.id, id));

    expect(Number(rows[0].fetchedAt)).toBe(now);
    expect(Number(rows[0].expiresAt)).toBe(now + 1000);
  });

  pgTest('does not delete expired subjects that are still referenced by games', async () => {
    await migrateDb();
    const subjectId = 910_000_000 + Math.floor(Math.random() * 10_000_000);
    const gameId = `cleanup-fk-${subjectId}`;
    const now = Date.now();

    try {
      await db.insert(subjects).values({
        id: subjectId,
        payload: JSON.stringify({ id: subjectId, name: 'cleanup-fk-test' }),
        relatedIds: '[]',
        fetchedAt: now - 2000,
        expiresAt: now - 1000,
      });
      await db.insert(games).values({
        id: gameId,
        subjectId,
        filters: '{}',
        usedHints: '[]',
        hintDeck: '[]',
        asked: '[]',
        score: 20,
        createdAt: now,
        updatedAt: now,
      });

      await cleanupExpiredSubjects(now);

      const kept = await db.select({ id: subjects.id }).from(subjects).where(eq(subjects.id, subjectId)).limit(1);
      expect(kept.length).toBe(1);

      await db.delete(games).where(eq(games.id, gameId));
      await cleanupExpiredSubjects(now);

      const removed = await db.select({ id: subjects.id }).from(subjects).where(eq(subjects.id, subjectId)).limit(1);
      expect(removed.length).toBe(0);
    } finally {
      await db.delete(games).where(eq(games.id, gameId));
      await db.delete(subjects).where(eq(subjects.id, subjectId));
    }
  });

  pgTest('tracks game status from pending to terminal states', async () => {
    await migrateDb();
    const subjectId = 920_000_000 + Math.floor(Math.random() * 10_000_000);
    const gameId = `status-${subjectId}`;
    const now = Date.now();

    try {
      await db.insert(subjects).values({
        id: subjectId,
        payload: JSON.stringify({ id: subjectId, name: 'status-test' }),
        relatedIds: '[]',
        fetchedAt: now,
        expiresAt: now + 1000,
      });
      await db.insert(games).values({
        id: gameId,
        subjectId,
        filters: '{}',
        usedHints: '[]',
        hintDeck: '[]',
        asked: '[]',
        score: 20,
        createdAt: now,
        updatedAt: now,
      });

      const pending = await db.select({ status: games.status }).from(games).where(eq(games.id, gameId)).limit(1);
      expect(pending[0].status).toBe('pending');

      await db
        .update(games)
        .set({ status: 'success', updatedAt: now + 1 })
        .where(eq(games.id, gameId));
      const success = await db.select({ status: games.status }).from(games).where(eq(games.id, gameId)).limit(1);
      expect(success[0].status).toBe('success');

      await expect(
        db
          .update(games)
          .set({ status: 'invalid' as any })
          .where(eq(games.id, gameId)),
      ).rejects.toThrow();
    } finally {
      await db.delete(games).where(eq(games.id, gameId));
      await db.delete(subjects).where(eq(subjects.id, subjectId));
    }
  });
});
