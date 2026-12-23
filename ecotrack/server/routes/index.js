import { Router } from 'express';
import { body } from 'express-validator';
import validate from '../middleware/validate.js';
import upload from '../middleware/upload.js';
import imageGuard from '../middleware/imageGuard.js';
import rateLimits from '../middleware/rateLimits.js';
import { protect, authorize } from '../middleware/auth.js';
import * as auth from '../controllers/authController.js';
import * as reports from '../controllers/reportController.js';
import * as collector from '../controllers/collectorController.js';
import * as admin from '../controllers/adminController.js';
import * as bins from '../controllers/binController.js';
import * as misc from '../controllers/miscController.js';
import publicOps from './publicOps.js';
import ops from './ops.js';

const r = Router();
const strongPw = body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters');

// public
r.get('/health', (req, res) => res.json({ ok: true }));
r.get('/public/stats', rateLimits.publicRead, misc.publicStats);
r.post('/auth/register', rateLimits.register, [body('name').trim().isLength({ min: 2 }).withMessage('Name is required'), body('email').isEmail().withMessage('Valid email required'), strongPw, validate], auth.register);
r.post('/auth/login', rateLimits.login, [body('email').isEmail().withMessage('Valid email required'), body('password').notEmpty().withMessage('Password required'), validate], auth.login);
bins.ingest && r.post('/bins/ingest', rateLimits.ingest, bins.ingest); // device key protected inside the controller
r.use(publicOps);

// authenticated
r.use(protect);
r.get('/auth/me', auth.me);
r.post('/auth/logout-all', auth.logoutAll);
r.patch('/auth/profile', auth.updateProfile);
r.get('/notifications', misc.listNotifications);
r.patch('/notifications/read-all', misc.readAll);
r.patch('/notifications/:id/read', misc.readOne);
r.get('/geo/reverse', rateLimits.geo, reports.geoReverse);
r.get('/ai/status', reports.aiInfo);
r.post('/ai/classify', authorize('citizen'), rateLimits.ai, upload.single('image'), imageGuard, reports.classify);

// citizen
r.post('/reports', authorize('citizen'), rateLimits.upload, upload.single('photo'), imageGuard, reports.createReport);
r.get('/reports/mine', authorize('citizen'), reports.myReports);
r.get('/reports/:id', reports.getReport); // role-checked inside
r.post('/reports/:id/verify', authorize('citizen'), rateLimits.upload, upload.single('photo'), imageGuard, (req, res, next) => (req.body?.action === 'reopen' ? rateLimits.reopen(req, res, next) : next()), reports.verify);
r.post('/pickups', authorize('citizen'), [body('wasteType').notEmpty(), body('address').trim().notEmpty().withMessage('Address is required'), validate], misc.createPickup);
r.get('/pickups/mine', authorize('citizen'), misc.myPickups);

// collector
r.get('/collector/tasks', authorize('collector'), collector.myTasks);
r.patch('/collector/tasks/:id/status', authorize('collector'), collector.updateTaskStatus);
r.post('/collector/tasks/:id/complete', authorize('collector'), rateLimits.completion, upload.single('photo'), imageGuard, collector.completeTask);

// bins
r.get('/bins', authorize('admin', 'collector'), bins.listBins);
r.post('/bins', authorize('admin'), bins.createBin);
r.post('/bins/simulate', authorize('admin'), bins.simulate);
r.post('/bins/:id/assign', authorize('admin'), bins.assignBin);
r.post('/bins/:id/empty', authorize('admin', 'collector'), bins.emptyBin);
r.post('/bins/:id/rotate-key', authorize('admin'), bins.rotateKey);
r.post('/bins/:id/revoke-key', authorize('admin'), bins.revokeKey);

// admin
r.use('/admin', authorize('admin'));
r.get('/admin/users', admin.listUsers);
r.patch('/admin/users/:id/active', admin.setActive);
r.get('/admin/collectors', admin.listCollectors);
r.post('/admin/collectors', [body('name').trim().isLength({ min: 2 }), body('email').isEmail(), strongPw, validate], admin.createCollector);
r.get('/admin/reports', admin.listReports);
r.patch('/admin/reports/:id/review', admin.reviewReport);
r.patch('/admin/reports/:id/assign', admin.assignReport);
r.get('/admin/analytics', admin.analytics);
r.get('/admin/pickups', admin.listPickups);
r.patch('/admin/pickups/:id', admin.updatePickup);
r.get('/admin/system', admin.systemStatus);
r.use(ops);
export default r;
