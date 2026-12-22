import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  lat: Number,
  lng: Number,
  status: { type: String, enum: ['pending', 'processing', 'ok', 'failed'], default: 'pending' },
  address: String,
  area: String,
  attempts: { type: Number, default: 0 },
  nextAttemptAt: { type: Date, default: Date.now },
  lockedUntil: Date,
  lastError: String,
  waiters: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ status: 1, nextAttemptAt: 1 });

export default mongoose.model('GeocodeCache', schema);
