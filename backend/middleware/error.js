module.exports = (err, req, res, next) => {
  let status = err.status || 500, message = err.message;
  if (err.name === 'ValidationError') { status = 400; message = Object.values(err.errors).map((e) => e.message).join(', '); }
  if (err.name === 'CastError') { status = 400; message = 'Invalid id or value'; }
  if (err.code === 11000) { status = 409; message = 'Email already registered'; }
  if (status === 500) console.error(err);
  res.status(status).json({ message: status === 500 ? 'Server error' : message });
};
