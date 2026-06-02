import { and, eq, gt } from 'drizzle-orm';
import { db, cleanupExpiredSubjects, games, subjects } from '../../utils/db';
import {
  findRandomCollectedSubject,
  findRandomSubject,
  getRelatedSubjectIds,
  getSubjectWithCharacters,
} from '../../utils/bangumi';
import {
  buildHintDeck,
  HINT_LIMIT,
  INITIAL_SCORE,
  API_QUOTA_EXCEEDED_MESSAGE,
  GAME_STATUS_PENDING,
} from '../../utils/game';

const TTL_MS = Number(process.env.SUBJECT_CACHE_TTL_MS || 7 * 24 * 60 * 60 * 1000);

export default defineEventHandler(async (event) => {
  await cleanupExpiredSubjects();
  const body = await readBody(event);
  const filters = body?.filters || {};
  const sourceMode = body?.sourceMode || filters?.sourceMode || 'filters';
  const random =
    sourceMode === 'collections'
      ? await findRandomCollectedSubject(body?.bangumiUid || filters?.bangumiUid)
      : await findRandomSubject(filters);
  const subjectId = Number(random.id);
  let subject: any | null = null;
  const cached = await db
    .select({ payload: subjects.payload })
    .from(subjects)
    .where(and(eq(subjects.id, subjectId), gt(subjects.expiresAt, Date.now())))
    .limit(1);
  if (!cached.length) {
    const [freshSubject, relatedIds] = await Promise.all([
      getSubjectWithCharacters(subjectId),
      getRelatedSubjectIds(subjectId),
    ]);
    subject = freshSubject;
    const now = Date.now();
    await db
      .insert(subjects)
      .values({
        id: subjectId,
        payload: JSON.stringify(freshSubject),
        relatedIds: JSON.stringify(relatedIds),
        fetchedAt: now,
        expiresAt: now + TTL_MS,
      })
      .onConflictDoUpdate({
        target: subjects.id,
        set: {
          payload: JSON.stringify(freshSubject),
          relatedIds: JSON.stringify(relatedIds),
          fetchedAt: now,
          expiresAt: now + TTL_MS,
        },
      });
  } else {
    subject = JSON.parse(cached[0].payload);
  }
  const aiConfig = { provider: body?.provider, ...(body?.aiConfig || {}) };
  let hintDeck: string[];
  try {
    hintDeck = await buildHintDeck(subject, aiConfig);
  } catch (err: any) {
    const message = String(err?.message || '提示生成失败');
    if (message.includes(API_QUOTA_EXCEEDED_MESSAGE)) {
      throw createError({
        statusCode: 429,
        statusMessage: API_QUOTA_EXCEEDED_MESSAGE,
        message: API_QUOTA_EXCEEDED_MESSAGE,
      });
    }
    throw createError({ statusCode: 400, statusMessage: '提示生成失败', message });
  }
  const initialHint = hintDeck[0];
  const sessionId = crypto.randomUUID();
  const now = Date.now();
  await db.insert(games).values({
    id: sessionId,
    subjectId,
    filters: JSON.stringify(filters),
    usedHints: JSON.stringify([initialHint]),
    hintDeck: JSON.stringify(hintDeck),
    asked: '[]',
    score: INITIAL_SCORE,
    status: GAME_STATUS_PENDING,
    createdAt: now,
    updatedAt: now,
  });
  return {
    sessionId,
    message: '新游戏已开始。你可以继续提问、要提示，或直接搜索并提交答案。',
    initialHint,
    remainingHints: HINT_LIMIT - 1,
    totalHints: HINT_LIMIT,
    score: INITIAL_SCORE,
    status: GAME_STATUS_PENDING,
  };
});
