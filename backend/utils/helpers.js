class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const isEmail = (s) => typeof s === 'string' && /^\S+@\S+\.\S+$/.test(s);
module.exports = { ApiError, asyncHandler, isEmail };
