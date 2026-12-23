import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { asyncHandler, httpError } from '../utils/helpers.js';

export const protect = asyncHandler(async (req, res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw httpError(401, 'Not authenticated');
  let payload;
  try { payload = jwt.verify(token, process.env.JWT_SECRET); } catch { throw httpError(401, 'Invalid or expired token'); }
  const user = await User.findById(payload.id);
  if (!user || !user.isActive) throw httpError(401, 'Account unavailable');
  if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) throw httpError(401, 'Session expired');
  req.user = user;
  next();
});
export const authorize = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : next(httpError(403, 'You do not have access to this resource'));
