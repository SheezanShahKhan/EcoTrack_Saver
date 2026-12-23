import { asyncHandler } from '../utils/helpers.js';
import { issueToken } from '../services/captureService.js';

export const createCaptureToken = asyncHandler(async (req, res) => {
  const result = await issueToken({
    user: req.user,
    purpose: req.body.purpose,
    targetId: req.body.targetId,
    mode: req.body.mode || 'standard',
    req,
  });
  res.status(201).json(result);
});
