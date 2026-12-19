import { validationResult } from 'express-validator';
export default (req, res, next) => {
  const r = validationResult(req);
  if (r.isEmpty()) return next();
  res.status(422).json({ message: r.array().map((e) => e.msg).join(', ') });
};
