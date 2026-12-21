import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tokenHash: { type: String, required: true, unique: true },
  family: { type: String, required: true },
  expiresAt: { type: Date, required: true },
  revokedAt: Date,
  replacedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'RefreshToken' },
  userAgent: { type: String, maxlength: 200 },
  ip: { type: String, maxlength: 64 },
}, { timestamps: true });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ user: 1, revokedAt: 1 });
schema.index({ family: 1 });

export default mongoose.model('RefreshToken', schema);
