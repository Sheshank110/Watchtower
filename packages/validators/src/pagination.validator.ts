import { z } from 'zod';
import {
  DEFAULT_PAGINATION_LIMIT,
  DEFAULT_PAGINATION_PAGE,
  MAX_PAGINATION_LIMIT,
} from '@watchtower/shared';

export const paginationQuerySchema = z.object({
  page: z.coerce
    .number()
    .int()
    .positive('Page must be a positive integer')
    .default(DEFAULT_PAGINATION_PAGE),
  limit: z.coerce
    .number()
    .int()
    .positive('Limit must be a positive integer')
    .max(MAX_PAGINATION_LIMIT, `Limit cannot exceed ${MAX_PAGINATION_LIMIT}`)
    .default(DEFAULT_PAGINATION_LIMIT),
});

export type PaginationQueryDto = z.infer<typeof paginationQuerySchema>;
