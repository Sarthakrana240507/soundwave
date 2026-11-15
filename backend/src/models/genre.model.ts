import { Schema, model } from 'mongoose';

const genreSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    color: { type: String, match: /^#[0-9a-fA-F]{6}$/ },
    imageUrl: String,
  },
  { timestamps: true },
);

export const Genre = model('Genre', genreSchema);
