import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';

const acceptSchema = z.strictObject({ token: z.string().min(1).max(200) });

/** Expects an authenticated request. */
export function invitationsRouter({ invitationService }) {
  const router = Router();

  router.post('/accept', validate({ body: acceptSchema }), async (req, res) => {
    const { token } = req.validated.body;
    res.json({ data: await invitationService.accept({ user: req.user, token }) });
  });

  return router;
}
