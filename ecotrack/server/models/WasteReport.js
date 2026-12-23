import mongoose from 'mongoose';
import crypto from 'crypto';

export const CATEGORIES = ['Plastic', 'Paper', 'Metal', 'Glass', 'Organic', 'E-waste', 'Mixed Waste'];
export const STATUSES = ['Pending', 'Under Review', 'Approved', 'Assigned', 'In Progress', 'Completed', 'Rejected', 'Pending Verification', 'Reopened'];
export const PRIORITIES = ['Low', 'Medium', 'High'];

export const photoSchema = new mongoose.Schema({
  url: String, publicId: String, provider: { type: String, enum: ['cloudinary', 'local'] },
  sha256: String, width: Number, height: Number, bytes: Number, mime: String,
}, { _id: false });
export const captureSchema = new mongoose.Schema({
  source: { type: String, enum: ['live-camera', 'gallery-upload'], required: true },
  capturedAt: Date,                       // device time of capture (live camera only, never invented)
  lat: Number, lng: Number, accuracy: Number,
  address: String, area: String,
  locationPermission: { type: String, enum: ['granted', 'denied', 'unavailable'], default: 'unavailable' },
  verified: { type: Boolean, default: false }, // live camera AND gps present
  flags: { type: [String], default: [] },
  trust: { type: String, enum: ['attested', 'unattested', 'offline-queued'], default: 'unattested' },
  tokenId: { type: mongoose.Schema.Types.ObjectId, ref: 'CaptureToken' },
  geocodeKey: String,
  addressPending: Boolean,
}, { _id: false });

const schema = new mongoose.Schema({
  complaintId: { type: String, unique: true, index: true },
  citizen: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  category: { type: String, enum: CATEGORIES, required: true, index: true },
  description: { type: String, trim: true, required: [true, 'Description is required'], maxlength: 1000 },
  photo: { type: photoSchema, required: true },
  capture: { type: captureSchema, required: true },
  geo: { type: { type: String, enum: ['Point'] }, coordinates: { type: [Number], default: undefined } },
  ai: {
    category: String, confidence: Number,
    mode: { type: String, enum: ['live', 'demo'] },
    userConfirmed: Boolean,               // false => citizen corrected the prediction
  },
  priority: { type: String, enum: PRIORITIES, default: 'Medium', index: true },
  status: { type: String, enum: STATUSES, default: 'Pending', index: true },
  taskStatus: { type: String, enum: ['Assigned', 'Accepted', 'In Progress', 'Completed'] },
  assignedCollector: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  rejectionReason: String,
  completion: {
    photo: photoSchema, capture: captureSchema, notes: String, completedAt: Date,
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, clientRequestId: String,
    geofence: { checked: Boolean, passed: Boolean, distanceM: Number, radiusM: Number, reason: String },
  },
  incident: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', index: true },
  clientRequestId: { type: String, maxlength: 64 },
  reopenCount: { type: Number, default: 0 },
  triage: { rule: String, autoApproved: Boolean, notes: { type: [String], default: undefined } },
  verification: { dueAt: Date, resolution: { type: String, enum: ['confirmed', 'auto-closed', 'reopened'] }, resolvedAt: Date },
  completionHistory: { type: [{ photo: photoSchema, capture: captureSchema, notes: String, completedAt: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, reopenedAt: Date, reopenReason: String, _id: false }], default: undefined },
  statusHistory: [{ status: String, note: String, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: { type: Date, default: Date.now }, _id: false }],
}, { timestamps: true }); // createdAt = server submission time

schema.index({ geo: '2dsphere' });
schema.index({ createdAt: -1 });
schema.index({ citizen: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, createdAt: -1, _id: -1 });
schema.index({ 'photo.sha256': 1 }, { sparse: true });
schema.index({ assignedCollector: 1, taskStatus: 1, updatedAt: -1 });
schema.index({ status: 1, 'verification.dueAt': 1 }, { partialFilterExpression: { status: 'Pending Verification' } });
schema.index({ citizen: 1, clientRequestId: 1 }, { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } });
schema.pre('validate', function () {
  if (!this.complaintId) this.complaintId = `ECO-${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
});
export default mongoose.model('WasteReport', schema);
