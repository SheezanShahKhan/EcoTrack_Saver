import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  citizen: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  wasteType: { type: String, enum: ['Household', 'Recyclables', 'Garden', 'Bulky', 'E-waste'], required: true },
  preferredDate: { type: Date, required: true },
  address: { type: String, required: true, trim: true, maxlength: 300 },
  notes: { type: String, trim: true, maxlength: 500 },
  status: { type: String, enum: ['Pending', 'Approved', 'Scheduled', 'Completed', 'Cancelled'], default: 'Pending', index: true },
  assignedCollector: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  scheduledDate: Date,
  completedAt: Date,
  completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  completionNotes: { type: String, trim: true, maxlength: 500 },
}, { timestamps: true });
schema.index({ assignedCollector: 1, status: 1 });
export default mongoose.model('PickupRequest', schema);
