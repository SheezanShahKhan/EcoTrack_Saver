import mongoose from 'mongoose';
import crypto from 'crypto';
import { CATEGORIES, PRIORITIES, photoSchema, captureSchema } from './WasteReport.js';

export const INCIDENT_STATUSES = ['Pending', 'Under Review', 'Approved', 'Assigned', 'In Progress', 'Pending Verification', 'Completed', 'Rejected', 'Reopened'];
export const CLUSTERABLE = ['Pending', 'Under Review', 'Approved', 'Assigned', 'Reopened'];
export const OPEN = ['Pending', 'Under Review', 'Approved', 'Assigned', 'In Progress', 'Reopened'];

const oid = (ref) => ({ type: mongoose.Schema.Types.ObjectId, ref });

const schema = new mongoose.Schema({
  code: { type: String, unique: true },
  category: { type: String, enum: CATEGORIES, required: true },
  geo: { type: { type: String, enum: ['Point'] }, coordinates: { type: [Number], default: undefined } },
  geoMissing: { type: Boolean, default: false },
  address: String,
  area: String,
  reports: [oid('WasteReport')],
  reporters: [oid('User')],
  reportCount: { type: Number, default: 1, min: 1 },
  reporterCount: { type: Number, default: 1, min: 1 },
  verifiedReportCount: { type: Number, default: 0 },
  status: { type: String, enum: INCIDENT_STATUSES, default: 'Pending' },
  taskStatus: { type: String, enum: ['Assigned', 'Accepted', 'In Progress', 'Completed'] },
  priority: { type: String, enum: PRIORITIES, default: 'Medium' },
  priorityScore: { type: Number, default: 0 },
  assignedCollector: oid('User'),
  firstReportAt: { type: Date, required: true },
  lastReportAt: Date,
  sla: {
    startAt: Date,
    dueAt: Date,
    cycle: { type: Number, default: 1 },
    escalationLevel: { type: Number, default: 0, min: 0, max: 3 },
    lastEscalatedAt: Date,
    breachedAt: Date,
    resolvedAt: Date,
  },
  completion: {
    photo: photoSchema,
    capture: captureSchema,
    notes: String,
    completedAt: Date,
    by: oid('User'),
    clientRequestId: String,
    geofence: { checked: Boolean, passed: Boolean, distanceM: Number, radiusM: Number, reason: String },
  },
  verification: {
    dueAt: Date,
    confirmedBy: [oid('User')],
    resolvedAt: Date,
    resolution: { type: String, enum: ['confirmed', 'auto-closed', 'reopened'] },
    reopenReason: String,
    reopenedBy: oid('User'),
    reopenPhoto: photoSchema,
  },
  reopenCount: { type: Number, default: 0 },
  needsAdminReview: { type: Boolean, default: false },
  triage: { rule: String, autoApproved: Boolean, notes: { type: [String], default: undefined } },
  completionHistory: {
    type: [{
      photo: photoSchema,
      capture: captureSchema,
      notes: String,
      completedAt: Date,
      by: oid('User'),
      reopenedAt: Date,
      reopenReason: String,
      _id: false,
    }],
    default: undefined,
  },
  statusHistory: [{ status: String, note: String, by: oid('User'), at: { type: Date, default: Date.now }, _id: false }],
}, { timestamps: true });

schema.pre('validate', function () {
  if (!this.code) this.code = `INC-${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
});

schema.index({ geo: '2dsphere' });
schema.index({ status: 1, priorityScore: -1 });
schema.index({ assignedCollector: 1, status: 1, priorityScore: -1 });
schema.index({ category: 1, status: 1, firstReportAt: -1 });
schema.index({ 'sla.dueAt': 1 }, { partialFilterExpression: { status: { $in: OPEN } } });
schema.index({ 'verification.dueAt': 1 }, { partialFilterExpression: { status: 'Pending Verification' } });
schema.index({ createdAt: -1, _id: -1 });

export default mongoose.model('Incident', schema);
