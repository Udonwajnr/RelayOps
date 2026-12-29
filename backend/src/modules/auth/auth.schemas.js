import { z } from 'zod';
import { emailSchema, nameSchema } from '../../utils/schemas.js';

// bcrypt ignores everything after 72 bytes, so longer input is rejected.
const MAX_PASSWORD_BYTES = 72;

const newPasswordSchema = z
  .string()
  .min(12, 'Must be at least 12 characters')
  .refine((value) => Buffer.byteLength(value) <= MAX_PASSWORD_BYTES, 'Must be at most 72 bytes');

export const registerSchema = z
  .strictObject({ email: emailSchema, password: newPasswordSchema, name: nameSchema })
  .refine(({ email, password }) => !password.toLowerCase().includes(email), {
    path: ['password'],
    message: 'Must not contain your email address',
  });

export const loginSchema = z.strictObject({
  email: emailSchema,
  // Password rules are not applied here: they would reveal nothing useful and
  // could lock out accounts created under older rules.
  password: z.string().min(1).max(1000),
});
