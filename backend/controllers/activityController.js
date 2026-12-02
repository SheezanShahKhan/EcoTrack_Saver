const Activity = require('../models/Activity');
const { RULES, calculate } = require('../utils/carbonCalculator');
const { ApiError, asyncHandler } = require('../utils/helpers');

// Points/CO2 are always RECALCULATED from the record (never added), so edits
// can't double-reward and deletes remove the points automatically.
function build(input, existing = {}) {
  const d = { ...existing, ...input };
  const rules = RULES[d.category];
  if (!rules) throw new ApiError(400, 'Invalid category');
  const calc = calculate(d.category, d.type, Number(d.quantity));
  if (!calc) throw new ApiError(400, 'Invalid activity type for category');
  if (!(Number(d.quantity) > 0)) throw new ApiError(400, 'Quantity must be positive');
  return { title: d.title, category: d.category, type: d.type, description: d.description,
    quantity: Number(d.quantity), unit: rules.unit, date: d.date || Date.now(), ...calc };
}
const find = async (req) => {
  const a = await Activity.findOne({ _id: req.params.id, userId: req.user.id });
  if (!a) throw new ApiError(404, 'Activity not found');
  return a;
};

exports.create = asyncHandler(async (req, res) => {
  const a = await Activity.create({ ...build(req.body), userId: req.user.id });
  res.status(201).json({ activity: a });
});

exports.list = asyncHandler(async (req, res) => {
  const { search, category, from, to, sort = '-date' } = req.query;
  const q = { userId: req.user.id };
  if (category) q.category = category;
  if (search) q.title = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  if (from || to) q.date = { ...(from && { $gte: new Date(from) }), ...(to && { $lte: new Date(to) }) };
  const allowed = ['date', '-date', 'ecoPoints', '-ecoPoints', 'co2Saved', '-co2Saved', 'title'];
  const activities = await Activity.find(q).sort(allowed.includes(sort) ? sort : '-date');
  res.json({ activities });
});

exports.get = asyncHandler(async (req, res) => res.json({ activity: await find(req) }));

exports.update = asyncHandler(async (req, res) => {
  const a = await find(req);
  const { title, category, type, description, quantity, date } = req.body;
  const patch = Object.fromEntries(Object.entries({ title, category, type, description, quantity, date }).filter(([, v]) => v !== undefined));
  Object.assign(a, build(patch, a.toObject()));
  await a.save();
  res.json({ activity: a });
});

exports.remove = asyncHandler(async (req, res) => {
  await (await find(req)).deleteOne();
  res.json({ message: 'Activity deleted' });
});

exports.rules = (req, res) => res.json({ rules: RULES });
