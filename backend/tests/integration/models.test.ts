import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Follow, Like, Notification, Playlist, RoomParticipant, User } from '../../src/models/index.js';
import { clearTestDb, startTestDb, stopTestDb } from '../helpers/db.js';

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);

const oid = () => new mongoose.Types.ObjectId();

describe('database constraints', () => {
  it('prevents duplicate likes', async () => {
    const doc = { userId: oid(), targetType: 'song' as const, targetId: oid() };
    await Like.create(doc);
    await expect(Like.create(doc)).rejects.toMatchObject({ code: 11000 });
  });

  it('prevents duplicate follows', async () => {
    const doc = { followerId: oid(), targetType: 'artist' as const, targetId: oid() };
    await Follow.create(doc);
    await expect(Follow.create(doc)).rejects.toMatchObject({ code: 11000 });
  });

  it('notification idempotency key blocks duplicate delivery per user', async () => {
    const userId = oid();
    const n = { userId, type: 'follower' as const, title: 'New follower', idempotencyKey: 'follow:abc' };
    await Notification.create(n);
    await expect(Notification.create(n)).rejects.toMatchObject({ code: 11000 });
    await expect(Notification.create({ ...n, userId: oid() })).resolves.toBeTruthy();
  });

  it('enforces unique email and firebaseUid', async () => {
    await User.create({ firebaseUid: 'f1', email: 'A@x.com', displayName: 'A' });
    await expect(User.create({ firebaseUid: 'f2', email: 'a@x.com', displayName: 'B' })).rejects.toMatchObject({ code: 11000 });
    await expect(User.create({ firebaseUid: 'f1', email: 'b@x.com', displayName: 'B' })).rejects.toMatchObject({ code: 11000 });
  });

  it('applies defaults safely (role=user, plan=free)', async () => {
    const u = await User.create({ firebaseUid: 'f3', email: 'c@x.com', displayName: 'C' });
    expect(u.role).toBe('user');
    expect(u.plan).toBe('free');
    expect(u.emailVerified).toBe(false);
  });

  it('rejects invalid enum values', async () => {
    await expect(Playlist.create({ name: 'x', ownerId: oid(), visibility: 'secret' as never })).rejects.toThrow(/visibility/);
  });

  it('prevents a user joining the same room twice', async () => {
    const p = { roomId: oid(), userId: oid() };
    await RoomParticipant.create(p);
    await expect(RoomParticipant.create(p)).rejects.toMatchObject({ code: 11000 });
  });
});
