const mongoose = require('mongoose');
const { CATEGORIES } = require('../utils/carbonCalculator');
const s = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, trim: true, maxlength: 500, default: '' },
  category: { type: String, enum: [...CATEGORIES, 'any'], default: 'any' },
  metric: { type: String, enum: ['quantity', 'count'], default: 'quantity' },
  targetValue: { type: Number, required: true, min: 1 },
  currentValue: { type: Number, default: 0 },
  unit: { type: String, required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  status: { type: String, enum: ['active', 'completed', 'expired'], default: 'active' },
}, { timestamps: true });
module.exports = mongoose.model('Goal', s);
