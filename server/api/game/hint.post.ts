import { and, eq } from 'drizzle-orm';
import { db, games } from '../../utils/db';
import { deductScore, HINT_COST, HINT_LIMIT, hintResponseFromUsedCount, GAME_STATUS_PENDING } from '../../utils/game';

export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const sessionId = String(body?.sessionId || '');
  if (!sessionId) throw createError({ statusCode: 400, statusMessage: '缺少 sessionId' });
  const rows = await db
    .select({
      usedHints: games.usedHints,
      hintDeck: games.hintDeck,
      score: games.score,
      status: games.status,
    })
    .from(games)
    .where(eq(games.id, sessionId))
    .limit(1);
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: '游戏不存在或已过期' });
  if (rows[0].status !== GAME_STATUS_PENDING) throw createError({ statusCode: 409, statusMessage: '游戏已经结束' });
  const used = JSON.parse(rows[0].usedHints || '[]');
  if (used.length >= HINT_LIMIT) {
    return {
      hint: '',
      remainingHints: 0,
      totalHints: HINT_LIMIT,
      exhausted: true,
      message: '提示次数已用完。',
      score: Number(rows[0].score) || 0,
      status: GAME_STATUS_PENDING,
    };
  }
  const deck = JSON.parse(rows[0].hintDeck || '[]');
  const hint = Array.isArray(deck) && deck[used.length] ? deck[used.length] : '无提示';
  used.push(hint);
  const score = deductScore(Number(rows[0].score), HINT_COST);
  const updated = await db
    .update(games)
    .set({ usedHints: JSON.stringify(used), score, updatedAt: Date.now() })
    .where(and(eq(games.id, sessionId), eq(games.status, GAME_STATUS_PENDING)))
    .returning({ id: games.id });
  if (!updated.length) throw createError({ statusCode: 409, statusMessage: '游戏已经结束' });
  return { ...hintResponseFromUsedCount(hint, used.length, score), status: GAME_STATUS_PENDING };
});
