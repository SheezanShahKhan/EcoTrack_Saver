import { Router } from 'express';
import * as auth from '../controllers/authController.js';
import * as pub from '../controllers/publicController.js';
import { originGuard } from '../services/tokenService.js';
import rateLimits from '../middleware/rateLimits.js';

const r = Router();
r.get('/public/sla', rateLimits.publicRead, pub.slaStats);
r.post('/auth/refresh', rateLimits.refresh, originGuard, auth.refresh);
r.post('/auth/logout', originGuard, auth.logout);
export default r;
