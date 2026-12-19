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
}, { timestamps: true });
schema.pre('save', function () {
  this.status = statusFor(this.fillPercentage);
  this.priority = this.fillPercentage >= 90 ? 'High' : this.fillPercentage >= 80 ? 'Medium' : 'Low';
});
export default mongoose.model('SmartBin', schema);
