const mongoose = require('mongoose');
const Activity = require('../models/Activity');
const Goal = require('../models/Goal');
const { asyncHandler } = require('../utils/helpers');
const goals = require('./goalController');

const uid = (req) => new mongoose.Types.ObjectId(req.user.id);
const sumWhere = (cond) => ({ $sum: { $cond: [cond, '$quantity', 0] } });

exports.dashboard = asyncHandler(async (req, res) => {
  const userId = uid(req);
  const [t] = await Activity.aggregate([{ $match: { userId } }, { $group: {
    _id: null, points: { $sum: '$ecoPoints' }, count: { $sum: 1 }, co2: { $sum: '$co2Saved' },
    water: sumWhere({ $eq: ['$category', 'water'] }), energy: sumWhere({ $eq: ['$category', 'energy'] }) } }]);
  const userGoals = await Goal.find({ userId }); await Promise.all(userGoals.map(goals.refresh));
  const recent = await Activity.find({ userId }).sort('-date').limit(5);
  res.json({
    totals: { ecoPoints: t?.points || 0, activities: t?.count || 0, co2SavedKg: +(t?.co2 || 0).toFixed(2),
      waterSavedLitres: t?.water || 0, energySavedKwh: t?.energy || 0, completedGoals: userGoals.filter((g) => g.status === 'completed').length },
    recentActivities: recent, goals: userGoals.filter((g) => g.status === 'active'),
    note: 'CO2 figures are rough estimates.' });
});

exports.analytics = asyncHandler(async (req, res) => {
  const userId = uid(req);
  const since7 = new Date(Date.now() - 6 * 864e5); since7.setHours(0, 0, 0, 0);
  const since6m = new Date(); since6m.setMonth(since6m.getMonth() - 5, 1); since6m.setHours(0, 0, 0, 0);
  const grp = (fmt, since) => Activity.aggregate([{ $match: { userId, date: { $gte: since } } },
    { $group: { _id: { $dateToString: { format: fmt, date: '$date' } }, count: { $sum: 1 }, co2: { $sum: '$co2Saved' },
      water: sumWhere({ $eq: ['$category', 'water'] }), energy: sumWhere({ $eq: ['$category', 'energy'] }) } }, { $sort: { _id: 1 } }]);
  const [weekly, monthly, categories] = await Promise.all([
    grp('%Y-%m-%d', since7), grp('%Y-%m', since6m),
    Activity.aggregate([{ $match: { userId } }, { $group: { _id: '$category', count: { $sum: 1 }, co2: { $sum: '$co2Saved' } } }]) ]);
  res.json({ weekly, monthly, categories });
});
