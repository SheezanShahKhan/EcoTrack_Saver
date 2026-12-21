import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, required: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  link: String,
  read: { type: Boolean, default: false },
}, { timestamps: true });
schema.index({ user: 1, read: 1, createdAt: -1 });
schema.index({ createdAt: 1 }, { expireAfterSeconds: (Number(process.env.NOTIFICATION_TTL_DAYS) || 90) * 86400 });
export default mongoose.model('Notification', schema);
