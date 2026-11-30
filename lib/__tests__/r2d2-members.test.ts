import { beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), kick: vi.fn(), access: vi.fn() }));
vi.mock('@/lib/ssrf', () => ({ safeFetch: mocks.fetch }));
vi.mock('@/lib/prisma', () => ({ default: { workspaceActionLog: { create: vi.fn() } } }));
vi.mock('@/lib/api-auth', () => ({ requireAuth: async () => ({ id: 'app-user' }) }));
vi.mock('@/lib/workspace-r2-access', () => ({ assertWorkspaceR2Access: mocks.access }));
vi.mock('@/lib/security', () => ({ getSafeErrorMessage: () => 'error' }));
vi.mock('@/lib/r2d2-rc-auth', () => ({ resolveR2RcAuth: async () => ({ ok: true, authToken: 'token', rcUserId: 'actor', rc: {
  getChannels: async () => [{ _id: 'room', name: 'support', t: 'c' }], kickFromRoom: mocks.kick,
} }) }));
import { RocketChatClient } from '@/lib/rocketchat';
import { POST } from '@/app/api/workspace/[id]/r2d2/route';

beforeEach(() => {
  vi.clearAllMocks();
  process.env.JWT_SECRET = 'test-only-secret';
  mocks.access.mockResolvedValue({ ok: true });
  mocks.kick.mockResolvedValue({ success: true });
});
const snapshot = (extra = {}) => jwt.sign({ workspaceId: 'workspace', appUserId: 'app-user', actorId: 'actor', roomId: 'room', memberIds: ['actor', 'one', 'two'], ...extra }, process.env.JWT_SECRET!, { audience: 'r2d2-members', expiresIn: '5m' });
const call = (removeIds: string[], token = snapshot()) => POST(new Request('http://localhost', { method: 'POST', body: JSON.stringify({ action: 'remove_selected_members', roomId: 'room', snapshot: token, removeIds }) }), { params: Promise.resolve({ id: 'workspace' }) });

describe('R2D2 removal boundary', () => {
  it('removes only explicitly selected snapshot members', async () => {
    expect((await call(['one'])).status).toBe(200);
    expect(mocks.kick).toHaveBeenCalledExactlyOnceWith('token', 'actor', 'room', 'c', 'one');
  });
  it.each([['actor'], ['new-member'], ['one', 'one']])('rejects protected, new or duplicate targets %j', async (...ids) => {
    expect((await call(ids)).status).toBe(400); expect(mocks.kick).not.toHaveBeenCalled();
  });
  it('rejects a snapshot from another workspace', async () => {
    expect((await call(['one'], snapshot({ workspaceId: 'other' }))).status).toBe(400);
    expect(mocks.kick).not.toHaveBeenCalled();
  });
  it('rejects invalid signatures', async () => {
    expect((await call(['one'], 'invalid')).status).toBe(409); expect(mocks.kick).not.toHaveBeenCalled();
  });
  it('enforces workspace access', async () => {
    mocks.access.mockResolvedValue({ ok: false, status: 403, error: 'denied' });
    expect((await call(['one'])).status).toBe(403); expect(mocks.kick).not.toHaveBeenCalled();
  });
});

describe('complete member pagination', () => {
  it('loads all pages even when server returns fewer than requested', async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ success: true, members: [{ _id: 'one' }], total: 2 }))
      .mockResolvedValueOnce(Response.json({ success: true, members: [{ _id: 'two' }], total: 2 }));
    expect(await new RocketChatClient('https://example.com').listRoomMembers('token', 'actor', 'room', 'p')).toHaveLength(2);
    expect(mocks.fetch.mock.calls[1][0]).toContain('offset=1');
    expect(mocks.fetch.mock.calls[0][0]).toContain('groups.members');
  });
  it('does not return a partial list on a later-page failure', async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ success: true, members: [{ _id: 'one' }], total: 2 }))
      .mockResolvedValueOnce(Response.json({ success: false }, { status: 403 }));
    await expect(new RocketChatClient('https://example.com').listRoomMembers('token', 'actor', 'room', 'c')).rejects.toThrow();
  });
});
