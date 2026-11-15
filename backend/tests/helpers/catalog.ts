import { Album, Artist, Genre, User } from '../../src/models/index.js';
import { signAccessToken, type Role } from '../../src/middlewares/auth.js';

let n = 0;
export async function makeUser(role: Role = 'user', extra: Record<string, unknown> = {}) {
  n++;
  const user = await User.create({ firebaseUid: `fb-${n}-${Date.now()}`, email: `u${n}-${Date.now()}@t.com`, displayName: `User ${n}`, emailVerified: true, role, ...extra });
  const token = signAccessToken({ id: String(user._id), role, sessionId: 'sess' });
  return { user, auth: { Authorization: `Bearer ${token}` } };
}

export async function makeCatalog() {
  const genre = await Genre.create({ name: 'Ambient', slug: 'ambient' });
  const artist = await Artist.create({ name: 'Test Artist', slug: 'test-artist', genres: [genre._id] });
  const album = await Album.create({ title: 'Test Album', artistId: artist._id, releaseDate: new Date('2024-01-01') });
  return { genre, artist, album };
}

import type { Types } from 'mongoose';
import { Song } from '../../src/models/index.js';
export async function makeSong(artistId: Types.ObjectId, extra: Record<string, unknown> = {}) {
  n++;
  const doc = new Song({
    title: `Song ${n}`, artistId, durationSec: 100, license: 'CC0', status: 'approved',
    audio: { storage: 'local', key: `audio/fake-${n}.wav`, mimeType: 'audio/wav', sizeBytes: 100 }, ...extra,
  });
  return doc.save();
}
