import jwt from 'jsonwebtoken';
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
export const httpError = (status, message, errorCode, extra) =>
  Object.assign(new Error(message), { status }, errorCode ? { errorCode } : {}, extra ? { extra } : {});
export const signToken = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
