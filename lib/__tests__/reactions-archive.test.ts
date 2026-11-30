import type { ReactionRatingSettings } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import { buildMonthlyPost, getLeaderboard } from '@/lib/reactions/service';

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ default: { reactionMonthlyResult: { findUnique } } }));

it('открывает и публикует закрытый месяц с новыми местами по сохранённым баллам', async () => {
  findUnique.mockResolvedValue({
    entries: [
      { username: 'anna', score: 21, place: 1 },
      { username: 'ivan', score: 21, place: 1 },
      { username: 'maria', score: 20, place: 3 },
      { username: 'oleg', score: 19, place: 4 },
    ],
    participants: 4, messages: 25, announcedAt: null,
  });
  const settings = { timezone: 'Europe/Moscow', topN: 3, mentionUsers: true } as ReactionRatingSettings;
  const board = await getLeaderboard('workspace', settings, '2026-10');
  expect(board.entries.map((e) => e.place)).toEqual([1, 1, 2, 3]);
  expect(board.totals).toEqual({ participants: 4, messages: 25, points: 81 });
  const post = await buildMonthlyPost('workspace', settings, '2026-10');
  expect(post).toContain([
    '🥇 @anna, @ivan — 1 место · 21 реакция у каждого',
    '🥈 @maria — 2 место · 20 реакций',
    '🥉 @oleg — 3 место · 19 реакций',
  ].join('\n'));
});
