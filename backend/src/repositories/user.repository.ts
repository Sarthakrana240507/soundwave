import { User } from '../models/index.js';

export const userRepository = {
  findById: (id: string) => User.findById(id),
  findByFirebaseUid: (uid: string) => User.findOne({ firebaseUid: uid }),
  findByEmail: (email: string) => User.findOne({ email: email.toLowerCase() }),
  create: (data: {
    firebaseUid: string;
    email: string;
    emailVerified: boolean;
    displayName: string;
    avatarUrl?: string;
  }) => User.create(data),
  updateById: (id: string, patch: Record<string, unknown>) =>
    User.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', runValidators: true }),
};
