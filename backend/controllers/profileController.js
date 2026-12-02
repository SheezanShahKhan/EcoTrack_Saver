const bcrypt = require('bcrypt');
const User = require('../models/User');
const Activity = require('../models/Activity');
const { ApiError, asyncHandler, isEmail } = require('../utils/helpers');

exports.get = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);
  const [p] = await Activity.aggregate([{ $match: { userId: user._id } }, { $group: { _id: null, pts: { $sum: '$ecoPoints' } } }]);
  res.json({ profile: { id: user._id, name: user.name, email: user.email, registeredAt: user.createdAt, ecoPoints: p?.pts || 0 } });
});

exports.update = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);
  const { name, email } = req.body;
  if (name !== undefined) { if (name.trim().length < 2) throw new ApiError(400, 'Name too short'); user.name = name; }
  if (email !== undefined) {
    if (!isEmail(email)) throw new ApiError(400, 'Valid email required');
    const taken = await User.findOne({ email: email.toLowerCase(), _id: { $ne: user._id } });
    if (taken) throw new ApiError(409, 'Email already registered');
    user.email = email;
  }
  await user.save();
  res.json({ profile: { name: user.name, email: user.email } });
});

exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!newPassword || newPassword.length < 8) throw new ApiError(400, 'New password must be at least 8 characters');
  const user = await User.findById(req.user.id).select('+password');
  if (!currentPassword || !(await bcrypt.compare(currentPassword, user.password))) throw new ApiError(401, 'Current password is incorrect');
  user.password = await bcrypt.hash(newPassword, 12);
  await user.save();
  res.json({ message: 'Password updated' });
});
