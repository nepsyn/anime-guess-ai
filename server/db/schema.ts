import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, pgTable, text } from 'drizzle-orm/pg-core';

export const gameStatusValues = ['pending', 'success', 'failed'] as const;

export const subjects = pgTable(
  'subjects',
  {
    id: integer('id').primaryKey(),
    payload: text('payload').notNull(),
    relatedIds: text('related_ids').notNull().default('[]'),
    fetchedAt: bigint('fetched_at', { mode: 'number' }).notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  },
  (table) => [index('subjects_expires_at_idx').on(table.expiresAt)],
);

export const games = pgTable(
  'games',
  {
    id: text('id').primaryKey(),
    subjectId: integer('subject_id')
      .notNull()
      .references(() => subjects.id),
    filters: text('filters').notNull(),
    usedHints: text('used_hints').notNull().default('[]'),
    hintDeck: text('hint_deck').notNull().default('[]'),
    asked: text('asked').notNull().default('[]'),
    score: integer('score').notNull().default(20),
    status: text('status', { enum: gameStatusValues }).notNull().default('pending'),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('games_subject_id_idx').on(table.subjectId),
    check('games_status_check', sql`${table.status} IN ('pending', 'success', 'failed')`),
  ],
);

export const schema = { subjects, games };
