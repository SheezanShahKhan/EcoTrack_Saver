import { httpError } from '../utils/helpers.js';
export const notFound = (req, res, next) => next(httpError(404, `Route not found: ${req.originalUrl}`));
export const errorHandler = (err, req, res, next) => { // eslint-disable-line
  let status = err.status || 500, message = err.message;
  if (err.name === 'ValidationError') { status = 422; message = Object.values(err.errors).map((e) => e.message).join(', '); }
  else if (err.name === 'CastError') { status = 400; message = 'Invalid identifier'; }
  else if (err.code === 11000) { status = 409; message = `Already exists: ${Object.keys(err.keyValue || {}).join(', ')}`; }
  else if (err.name === 'MulterError' && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ message: 'File too large', code: 'FILE_TOO_LARGE' });
  }
  else if (err.name === 'MulterError') { status = 400; message = err.message; }
  if (status >= 500) console.error(err);
  res.status(status).json({
    message: status >= 500 && process.env.NODE_ENV === 'production' ? 'Server error' : message,
    ...(err.errorCode && { code: err.errorCode }),
    ...(err.extra || {}),
  });
};
