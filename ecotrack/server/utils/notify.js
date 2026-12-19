import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { emitTo } from '../services/socket.js';

export async function notifyUser(userId, { type, title, message, link }) {
  const n = await Notification.create({ user: userId, type, title, message, link });
  emitTo(`user:${userId}`, 'notification', n);
  return n;
}
export async function notifyAdmins(payload) {
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id');
  await Promise.all(admins.map((a) => notifyUser(a._id, payload)));
}
