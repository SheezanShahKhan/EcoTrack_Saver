import mongoose from 'mongoose';

const oid = (ref) => ({ type: mongoose.Schema.Types.ObjectId, ref });

const schema = new mongoose.Schema({
  user: { ...oid('User'), required: true },
  purpose: { type: String, enum: ['report', 'completion'], required: true },
  target: oid('WasteReport'),
  incident: oid('Incident'),
  mode: { type: String, enum: ['standard', 'field'], default: 'standard' },
  tokenHash: { type: String, required: true, unique: true },
  issuedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  usedAt: Date,
  usedFor: { kind: { type: String, enum: ['report', 'completion'] }, id: mongoose.Schema.Types.ObjectId },
  ip: { type: String, maxlength: 64 },
  userAgent: { type: String, maxlength: 200 },
});

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ user: 1, issuedAt: -1 });

export default mongoose.model('CaptureToken', schema);
