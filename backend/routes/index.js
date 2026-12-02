const router = require('express').Router();
const auth = require('../middleware/auth');
const a = require('../controllers/authController');
const act = require('../controllers/activityController');
const g = require('../controllers/goalController');
const s = require('../controllers/statsController');
const p = require('../controllers/profileController');

router.post('/register', a.register);
router.post('/login', a.login);
router.post('/logout', a.logout);
router.get('/me', auth, a.me);

router.get('/activity-rules', auth, act.rules);
router.route('/activities').post(auth, act.create).get(auth, act.list);
router.route('/activities/:id').get(auth, act.get).patch(auth, act.update).delete(auth, act.remove);
router.route('/goals').post(auth, g.create).get(auth, g.list);
router.route('/goals/:id').get(auth, g.get).patch(auth, g.update).delete(auth, g.remove);

router.get('/dashboard', auth, s.dashboard);
router.get('/analytics', auth, s.analytics);
router.get('/profile', auth, p.get);
router.patch('/profile', auth, p.update);
router.patch('/profile/change-password', auth, p.changePassword);
module.exports = router;
