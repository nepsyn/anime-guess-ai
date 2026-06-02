import { and, eq } from 'drizzle-orm';
import { db, games, subjects } from '../../utils/db';
import { getRelatedSubjectIds, getSubject } from '../../utils/bangumi';
import {
  compareGuessOverlap,
  deductScore,
  isCorrectGuess,
  publicAnswer,
  WRONG_GUESS_COST,
  GAME_STATUS_PENDING,
  GAME_STATUS_SUCCESS,
} from '../../utils/game';

export default defineEventHandler(async (event) => {
  const body = await readBody(event);
  const sessionId = String(body?.sessionId || '');
  const guessId = Number(body?.subjectId);
  if (!sessionId || !Number.isFinite(guessId))
    throw createError({ statusCode: 400, statusMessage: '缺少 sessionId 或 subjectId' });
  const rows = await db
    .select({
      subjectId: games.subjectId,
      score: games.score,
      status: games.status,
      payload: subjects.payload,
      relatedIds: subjects.relatedIds,
    })
    .from(games)
    .innerJoin(subjects, eq(subjects.id, games.subjectId))
    .where(eq(games.id, sessionId))
    .limit(1);
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: '游戏不存在或已过期' });
  if (rows[0].status !== GAME_STATUS_PENDING) throw createError({ statusCode: 409, statusMessage: '游戏已经结束' });
  const subjectId = Number(rows[0].subjectId);
  const storedRelatedIds = JSON.parse(rows[0].relatedIds || '[]');
  let relatedIds = Array.isArray(storedRelatedIds) ? storedRelatedIds.map(Number).filter(Boolean) : [];
  let correct = isCorrectGuess(guessId, { subjectId, relatedIds });

  if (!correct) {
    const freshRelatedIds = await getRelatedSubjectIds(subjectId);
    relatedIds = [...new Set([...relatedIds, ...freshRelatedIds])];
    correct = isCorrectGuess(guessId, { subjectId, relatedIds });
    if (freshRelatedIds.length) {
      await db
        .update(subjects)
        .set({ relatedIds: JSON.stringify(relatedIds), fetchedAt: Date.now() })
        .where(eq(subjects.id, subjectId));
    }
  }

  if (!correct) {
    const guessedRelatedIds = await getRelatedSubjectIds(guessId);
    correct = guessedRelatedIds.map(Number).includes(subjectId);
  }

  const sameSeries = correct && guessId !== subjectId;
  const subject = JSON.parse(rows[0].payload);
  const currentScore = Number(rows[0].score) || 0;
  const score = correct ? currentScore : deductScore(currentScore, WRONG_GUESS_COST);
  let similarities: ReturnType<typeof compareGuessOverlap> = [];
  if (!correct) {
    const guessedSubject = await getSubject(guessId);
    similarities = compareGuessOverlap(guessedSubject, subject);
    const updated = await db
      .update(games)
      .set({ score, updatedAt: Date.now() })
      .where(and(eq(games.id, sessionId), eq(games.status, GAME_STATUS_PENDING)))
      .returning({ id: games.id });
    if (!updated.length) throw createError({ statusCode: 409, statusMessage: '游戏已经结束' });
  } else {
    const updated = await db
      .update(games)
      .set({ status: GAME_STATUS_SUCCESS, updatedAt: Date.now() })
      .where(and(eq(games.id, sessionId), eq(games.status, GAME_STATUS_PENDING)))
      .returning({ id: games.id });
    if (!updated.length) throw createError({ statusCode: 409, statusMessage: '游戏已经结束' });
  }
  return {
    correct,
    sameSeries,
    score,
    status: correct ? GAME_STATUS_SUCCESS : GAME_STATUS_PENDING,
    similarities,
    answer: correct ? publicAnswer(subject) : undefined,
    message: correct
      ? sameSeries
        ? '你猜的是同一动画的不同季度/关联条目，也算答对啦！'
        : '答对了！'
      : '不是这部动画哦，请再接再厉~',
  };
});
