import { z } from 'zod';
import { ASSIGNABLE_API_KEY_SCOPES } from '@watchtower/shared';

const allowedScopeSet = new Set<string>(ASSIGNABLE_API_KEY_SCOPES);

export const createApiKeySchema = z.object({
  name: z.string().trim().min(2, 'API key name must be at least 2 characters').max(100),
  scopes: z
    .array(z.string())
    .min(1, 'Select at least one permission scope')
    .refine(
      (scopes) => scopes.every((s) => allowedScopeSet.has(s)),
      'One or more requested scopes are invalid or not assignable to API keys',
    ),
  expiresAt: z
    .string()
    .datetime({ message: 'expiresAt must be a valid ISO 8601 datetime' })
    .nullable()
    .optional(),
});

export type CreateApiKeyDto = z.infer<typeof createApiKeySchema>;
