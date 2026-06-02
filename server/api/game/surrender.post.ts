import { and, eq } from 'drizzle-orm';
import { db, games, subjects } from '../../utils/db';
import { GAME_STATUS_FAILED, GAME_STATUS_PENDING, publicAnswer } from '../../utils/game';

export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const sessionId = String(body?.sessionId || '');
  if (!sessionId) throw createError({ statusCode: 400, statusMessage: '缺少 sessionId' });

  const rows = await db
    .select({ status: games.status, payload: subjects.payload })
    .from(games)
    .innerJoin(subjects, eq(subjects.id, games.subjectId))
    .where(eq(games.id, sessionId))
    .limit(1);
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: '游戏不存在或已过期' });
  if (rows[0].status !== GAME_STATUS_PENDING) throw createError({ statusCode: 409, statusMessage: '游戏已经结束' });

  const subject = JSON.parse(rows[0].payload);
  const updated = await db
    .update(games)
    .set({ score: 0, status: GAME_STATUS_FAILED, updatedAt: Date.now() })
    .where(and(eq(games.id, sessionId), eq(games.status, GAME_STATUS_PENDING)))
    .returning({ id: games.id });
  if (!updated.length) throw createError({ statusCode: 409, statusMessage: '游戏已经结束' });
  return {
    answer: publicAnswer(subject),
    score: 0,
    status: GAME_STATUS_FAILED,
    message: '已放弃，答案揭晓。',
  };
});
