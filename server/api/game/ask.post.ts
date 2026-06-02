import { and, eq } from 'drizzle-orm';
import { db, games, subjects } from '../../utils/db';
import { answerQuestion } from '../../utils/ai';
import { deductScore, QUESTION_COST, API_QUOTA_EXCEEDED_MESSAGE, GAME_STATUS_PENDING } from '../../utils/game';

export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const sessionId = String(body?.sessionId || '');
  const question = String(body?.question || '').trim();
  if (!sessionId || !question) throw createError({ statusCode: 400, statusMessage: '缺少 sessionId 或 question' });
  const rows = await db
    .select({
      asked: games.asked,
      score: games.score,
      status: games.status,
      payload: subjects.payload,
    })
    .from(games)
    .innerJoin(subjects, eq(subjects.id, games.subjectId))
    .where(eq(games.id, sessionId))
    .limit(1);
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: '游戏不存在或已过期' });
  if (rows[0].status !== GAME_STATUS_PENDING) throw createError({ statusCode: 409, statusMessage: '游戏已经结束' });
  const subject = JSON.parse(rows[0].payload);
  let result;
  try {
    result = await answerQuestion(subject, question, { provider: body?.provider, ...(body?.aiConfig || {}) });
  } catch (err: any) {
    if (err?.message === API_QUOTA_EXCEEDED_MESSAGE) {
      throw createError({
        statusCode: 429,
        statusMessage: API_QUOTA_EXCEEDED_MESSAGE,
        message: API_QUOTA_EXCEEDED_MESSAGE,
      });
    }
    throw err;
  }
  const asked = JSON.parse(rows[0].asked || '[]');
  const score = deductScore(Number(rows[0].score), QUESTION_COST);
  asked.push({ question, ...result, score, at: Date.now() });
  const updated = await db
    .update(games)
    .set({ asked: JSON.stringify(asked), score, updatedAt: Date.now() })
    .where(and(eq(games.id, sessionId), eq(games.status, GAME_STATUS_PENDING)))
    .returning({ id: games.id });
  if (!updated.length) throw createError({ statusCode: 409, statusMessage: '游戏已经结束' });
  return { ...result, score, status: GAME_STATUS_PENDING };
});
