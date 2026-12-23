import request from 'supertest';
import User from '../../models/User.js';
import Collector from '../../models/Collector.js';
import app from './app.js';

export async function createAndLoginUser({
  name = 'Test User',
  email = `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@ecotrack.local`,
  password = 'Password@123',
  role = 'citizen',
  isActive = true,
  phone = '9876543210',
} = {}) {
  const user = await User.create({ name, email, password, role, isActive, phone });
  if (role === 'collector') {
    await Collector.create({ user: user._id, zone: 'Zone A', vehicleType: 'Van' });
  }
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return { user, token: res.body.token, res };
}
