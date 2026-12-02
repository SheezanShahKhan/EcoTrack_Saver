const mongoose = require('mongoose');
const { CATEGORIES } = require('../utils/carbonCalculator');
const s = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  category: { type: String, required: true, enum: CATEGORIES },
  type: { type: String, required: true }, // sub-type, e.g. "cycling" (extension to the spec)
  description: { type: String, trim: true, maxlength: 500, default: '' },
  quantity: { type: Number, required: true, min: 0.01 },
  unit: { type: String, required: true },
  co2Saved: { type: Number, default: 0 },
  ecoPoints: { type: Number, default: 0 },
  date: { type: Date, required: true, default: Date.now },
}, { timestamps: true });
s.index({ userId: 1, date: -1 });
module.exports = mongoose.model('Activity', s);
