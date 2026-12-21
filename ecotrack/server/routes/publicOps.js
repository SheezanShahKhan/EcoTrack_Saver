import { Router } from 'express';
import * as auth from '../controllers/authController.js';
import { originGuard } from '../services/tokenService.js';

const r = Router();
r.post('/auth/refresh', originGuard, auth.refresh);
r.post('/auth/logout', originGuard, auth.logout);
export default r;
