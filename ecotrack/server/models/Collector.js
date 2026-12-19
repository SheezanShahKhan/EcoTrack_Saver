import mongoose from 'mongoose';
const collectorSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  vehicleNumber: { type: String, trim: true, maxlength: 20 },
  zone: { type: String, trim: true, maxlength: 80 },
  isAvailable: { type: Boolean, default: true },
  completedCount: { type: Number, default: 0, min: 0 },
}, { timestamps: true });
export default mongoose.model('Collector', collectorSchema);
