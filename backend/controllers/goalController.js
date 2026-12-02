const Goal = require('../models/Goal');
const Activity = require('../models/Activity');
const { ApiError, asyncHandler } = require('../utils/helpers');

// Progress is derived from the user's activities inside the goal's date range.
async function refresh(goal) {
  const match = { userId: goal.userId, date: { $gte: goal.startDate, $lte: goal.endDate } };
  if (goal.category !== 'any') match.category = goal.category;
  const [r] = await Activity.aggregate([{ $match: match }, { $group: { _id: null, qty: { $sum: '$quantity' }, n: { $sum: 1 } } }]);
  goal.currentValue = r ? (goal.metric === 'count' ? r.n : r.qty) : 0;
  goal.status = goal.currentValue >= goal.targetValue ? 'completed' : goal.endDate < new Date() ? 'expired' : 'active';
  await goal.save();
  return goal;
}
const find = async (req) => {
  const g = await Goal.findOne({ _id: req.params.id, userId: req.user.id });
  if (!g) throw new ApiError(404, 'Goal not found');
  return g;
};
const FIELDS = ['title', 'description', 'category', 'metric', 'targetValue', 'unit', 'startDate', 'endDate'];
const pick = (b) => Object.fromEntries(FIELDS.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));
const checkDates = (g) => { if (new Date(g.endDate) < new Date(g.startDate)) throw new ApiError(400, 'End date must be after start date'); };

exports.refresh = refresh;
exports.create = asyncHandler(async (req, res) => {
  const data = pick(req.body); checkDates(data);
  res.status(201).json({ goal: await refresh(await Goal.create({ ...data, userId: req.user.id })) });
});
exports.list = asyncHandler(async (req, res) => {
  const goals = await Goal.find({ userId: req.user.id }).sort('-createdAt');
  res.json({ goals: await Promise.all(goals.map(refresh)) });
});
exports.get = asyncHandler(async (req, res) => res.json({ goal: await refresh(await find(req)) }));
exports.update = asyncHandler(async (req, res) => {
  const g = await find(req); Object.assign(g, pick(req.body)); checkDates(g);
  res.json({ goal: await refresh(g) });
});
exports.remove = asyncHandler(async (req, res) => { await (await find(req)).deleteOne(); res.json({ message: 'Goal deleted' }); });
