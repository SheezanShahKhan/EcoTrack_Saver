const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { ApiError, asyncHandler, isEmail } = require('../utils/helpers');

const cookieOpts = () => ({ httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 3600 * 1000 });
const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, createdAt: u.createdAt });
const issue = (res, user) => {
  const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
  res.cookie('token', token, cookieOpts());
};

exports.register = asyncHandler(async (req, res) => {
  const { name, email, password, confirmPassword } = req.body;
  if (!name || name.trim().length < 2) throw new ApiError(400, 'Name must be at least 2 characters');
  if (!isEmail(email)) throw new ApiError(400, 'Valid email required');
  if (!password || password.length < 8) throw new ApiError(400, 'Password must be at least 8 characters');
  if (password !== confirmPassword) throw new ApiError(400, 'Passwords do not match');
  if (await User.findOne({ email: email.toLowerCase() })) throw new ApiError(409, 'Email already registered');
  const user = await User.create({ name, email, password: await bcrypt.hash(password, 12) });
  issue(res, user);
  res.status(201).json({ user: publicUser(user) });
});

exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!isEmail(email) || !password) throw new ApiError(400, 'Email and password required');
  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
  if (!user || !(await bcrypt.compare(password, user.password))) throw new ApiError(401, 'Invalid credentials');
  issue(res, user);
  res.json({ user: publicUser(user) });
});

exports.logout = (req, res) => {
  res.clearCookie('token', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
  res.json({ message: 'Logged out' });
};

exports.me = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) throw new ApiError(401, 'User no longer exists');
  res.json({ user: publicUser(user) });
});
