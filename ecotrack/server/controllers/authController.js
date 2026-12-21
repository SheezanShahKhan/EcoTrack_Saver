import User from '../models/User.js';
import { asyncHandler, httpError, signToken } from '../utils/helpers.js';
import { str } from '../utils/sanitize.js';

export const register = asyncHandler(async (req, res) => {
  const { name, password, phone, address } = req.body;
  const email = str(req.body.email, 200);
  if (!email) throw httpError(422, 'Valid email required');
  if (await User.findOne({ email: email.toLowerCase() })) throw httpError(409, 'An account with this email already exists');
  const user = await User.create({ name, email, password, phone, address, role: 'citizen' }); // public signup is always citizen
  res.status(201).json({ token: signToken(user.id), user });
});
export const login = asyncHandler(async (req, res) => {
  const email = str(req.body.email, 200);
  const password = str(req.body.password, 200);
  const user = email ? await User.findOne({ email: email.toLowerCase() }).select('+password') : null;
  if (!user || !password || !(await user.matchPassword(password))) throw httpError(401, 'Incorrect email or password');
  if (!user.isActive) throw httpError(403, 'This account has been deactivated');
  res.json({ token: signToken(user.id), user });
});
export const me = (req, res) => res.json({ user: req.user });
export const updateProfile = asyncHandler(async (req, res) => {
  for (const k of ['name', 'phone', 'address']) if (req.body[k] !== undefined) req.user[k] = str(req.body[k], 200) ?? req.user[k];
  if (req.body.password) {
    if (typeof req.body.password !== 'string' || req.body.password.length < 8) throw httpError(422, 'Password must be at least 8 characters');
    if (typeof req.body.currentPassword !== 'string' || !req.body.currentPassword) throw httpError(422, 'Current password is required');
    const withPw = await User.findById(req.user.id).select('+password');
    if (!withPw || !(await withPw.matchPassword(req.body.currentPassword))) throw httpError(403, 'Current password is incorrect');
    req.user.password = req.body.password;
  }
  await req.user.save();
  res.json({ user: req.user });
});
