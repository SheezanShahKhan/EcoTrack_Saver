import bcrypt from 'bcrypt';
import User from '../models/User.js';
import RefreshToken from '../models/RefreshToken.js';
import { asyncHandler, httpError } from '../utils/helpers.js';
import { str } from '../utils/sanitize.js';
import { signAccessToken, issueRefresh, rotateRefresh, revokeFamily, revokeAllForUser, clearRefreshCookie, sha256Hex } from '../services/tokenService.js';
import { disconnectUser } from '../services/socket.js';

const DUMMY_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKxGhu6U9Q3aW8k6G3uG6vW4xQ6pP6z6K6K6K';

export const register = asyncHandler(async (req, res) => {
  const { name, password, phone, address } = req.body;
  const email = str(req.body.email, 200);
  if (!email) throw httpError(422, 'Valid email required');
  if (await User.findOne({ email: email.toLowerCase() })) throw httpError(409, 'An account with this email already exists');
  const user = await User.create({ name, email, password, phone, address, role: 'citizen' }); // public signup is always citizen
  const token = signAccessToken(user);
  await issueRefresh(res, user, req);
  res.status(201).json({ token, user });
});
export const login = asyncHandler(async (req, res) => {
  const email = str(req.body.email, 200);
  const password = str(req.body.password, 200);
  const user = email ? await User.findOne({ email: email.toLowerCase() }).select('+password') : null;
  if (!user) {
    await bcrypt.compare(password || '', DUMMY_HASH);
    throw httpError(401, 'Incorrect email or password');
  }
  if (!password || !(await user.matchPassword(password))) throw httpError(401, 'Incorrect email or password');
  if (!user.isActive) throw httpError(403, 'This account has been deactivated');
  const token = signAccessToken(user);
  await issueRefresh(res, user, req);
  res.json({ token, user });
});
export const refresh = asyncHandler(async (req, res) => {
  res.json(await rotateRefresh(req, res));
});
export const logout = asyncHandler(async (req, res) => {
  const raw = req.cookies?.eco_rt;
  if (raw) {
    const tok = await RefreshToken.findOne({ tokenHash: sha256Hex(raw) });
    if (tok) await revokeFamily(tok.family);
  }
  clearRefreshCookie(res);
  res.json({ ok: true });
});
export const logoutAll = asyncHandler(async (req, res) => {
  await revokeAllForUser(req.user.id);
  req.user.tokenVersion = (req.user.tokenVersion ?? 0) + 1;
  await req.user.save();
  disconnectUser(req.user.id);
  clearRefreshCookie(res);
  res.json({ ok: true });
});
export const me = (req, res) => res.json({ user: req.user });
export const updateProfile = asyncHandler(async (req, res) => {
  for (const k of ['name', 'phone', 'address']) if (req.body[k] !== undefined) req.user[k] = str(req.body[k], 200) ?? req.user[k];
  let pwChanged = false;
  if (req.body.password) {
    if (typeof req.body.password !== 'string' || req.body.password.length < 8) throw httpError(422, 'Password must be at least 8 characters');
    if (typeof req.body.currentPassword !== 'string' || !req.body.currentPassword) throw httpError(422, 'Current password is required');
    const withPw = await User.findById(req.user.id).select('+password');
    if (!withPw || !(await withPw.matchPassword(req.body.currentPassword))) throw httpError(403, 'Current password is incorrect');
    req.user.password = req.body.password;
    req.user.tokenVersion = (req.user.tokenVersion ?? 0) + 1;
    pwChanged = true;
  }
  await req.user.save();
  if (pwChanged) {
    await revokeAllForUser(req.user.id);
    await issueRefresh(res, req.user, req);
    disconnectUser(req.user.id);
    return res.json({ user: req.user, token: signAccessToken(req.user) });
  }
  res.json({ user: req.user });
});
