const jwt = require('jsonwebtoken');
const { ApiError } = require('../utils/helpers');
module.exports = (req, res, next) => {
  const token = req.cookies && req.cookies.token;
  if (!token) return next(new ApiError(401, 'Authentication required'));
  try { req.user = { id: jwt.verify(token, process.env.JWT_SECRET).id }; next(); }
  catch { next(new ApiError(401, 'Invalid or expired session')); }
};
