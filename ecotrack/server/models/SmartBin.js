import mongoose from 'mongoose';
export const statusFor = (p) => (p >= 90 ? 'Full' : p >= 80 ? 'Almost Full' : p >= 10 ? 'Normal' : 'Empty');
const schema = new mongoose.Schema({
  binId: { type: String, required: true, unique: true, uppercase: true, trim: true },
  name: { type: String, trim: true },
  location: { lat: { type: Number, required: true, min: -90, max: 90 }, lng: { type: Number, required: true, min: -180, max: 180 }, address: String },
  fillPercentage: { type: Number, default: 0, min: 0, max: 100 },
  status: { type: String, enum: ['Empty', 'Normal', 'Almost Full', 'Full'], default: 'Empty', index: true },
  priority: { type: String, enum: ['Low', 'Medium', 'High'], default: 'Low' },
  lastUpdated: { type: Date, default: Date.now },
  isSimulated: { type: Boolean, default: true },   // true => values come from the built-in simulator, not hardware
  assignedCollector: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  geo: { type: { type: String, enum: ['Point'] }, coordinates: { type: [Number], default: undefined } },
  apiKeyHash: { type: String, select: false },
  apiKeyPrefix: { type: String },
  apiKeyRotatedAt: Date,
  apiKeyRevokedAt: Date,
  apiKeyLastUsedAt: Date,
  fault: { state: { type: String, enum: ['none', 'oscillating'], default: 'none' }, reason: String, since: Date },
  recentReadings: { type: [{ v: Number, at: Date, _id: false }], default: [], select: false },
}, { timestamps: true });
schema.pre('validate', function () {
  const { lat, lng } = this.location || {};
  if (Number.isFinite(lat) && Number.isFinite(lng) && (this.isNew || this.isModified('location.lat') || this.isModified('location.lng') || !this.geo?.coordinates?.length))
    this.geo = { type: 'Point', coordinates: [lng, lat] };
});
schema.pre('save', function () {
  this.status = statusFor(this.fillPercentage);
  this.priority = this.fillPercentage >= 90 ? 'High' : this.fillPercentage >= 80 ? 'Medium' : 'Low';
});
schema.index({ geo: '2dsphere' });
schema.index({ apiKeyHash: 1 }, { unique: true, sparse: true });
schema.index({ assignedCollector: 1, fillPercentage: -1 });
schema.set('toJSON', { transform: (d, r) => { delete r.apiKeyHash; delete r.recentReadings; return r; } });
export default mongoose.model('SmartBin', schema);
