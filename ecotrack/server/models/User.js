import mongoose from 'mongoose';
import bcrypt from 'bcrypt';

const userSchema = new mongoose.Schema({
  name: { type: String, required: [true, 'Name is required'], trim: true, minlength: 2, maxlength: 80 },
  email: { type: String, required: [true, 'Email is required'], unique: true, lowercase: true, trim: true, match: [/^\S+@\S+\.\S+$/, 'Invalid email'] },
  password: { type: String, required: true, minlength: [8, 'Password must be at least 8 characters'], select: false },
  role: { type: String, enum: ['citizen', 'collector', 'admin'], default: 'citizen', index: true },
  phone: { type: String, trim: true, maxlength: 20 },
  address: { type: String, trim: true, maxlength: 200 },
  isActive: { type: Boolean, default: true },
  tokenVersion: { type: Number, default: 0 },
}, { timestamps: true });

userSchema.pre('save', async function () {
  if (this.isModified('password')) this.password = await bcrypt.hash(this.password, 12);
});
userSchema.methods.matchPassword = function (p) { return bcrypt.compare(p, this.password); };
userSchema.set('toJSON', { transform: (d, r) => { delete r.password; delete r.tokenVersion; delete r.__v; return r; } });
export default mongoose.model('User', userSchema);
