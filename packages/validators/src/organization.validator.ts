import { z } from 'zod';
import { UserRole } from '@watchtower/shared';

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, 'Organization name must be at least 2 characters').max(100),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, 'Slug must be at least 2 characters')
    .max(100)
    .regex(slugRegex, 'Slug may only contain lowercase letters, numbers, and hyphens')
    .optional(),
});

export const updateOrganizationSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Organization name must be at least 2 characters')
      .max(100)
      .optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .min(2, 'Slug must be at least 2 characters')
      .max(100)
      .regex(slugRegex, 'Slug may only contain lowercase letters, numbers, and hyphens')
      .optional(),
  })
  .refine((data) => data.name !== undefined || data.slug !== undefined, {
    message: 'At least one field (name or slug) must be provided',
  });

export const updateMemberRoleSchema = z.object({
  role: z.nativeEnum(UserRole),
});

export const createInvitationSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please provide a valid email address').max(255),
  role: z.enum([UserRole.ADMIN, UserRole.MEMBER, UserRole.VIEWER, UserRole.BILLING]),
});

export const invitationTokenSchema = z.object({
  token: z.string().trim().min(16, 'Invalid invitation token').max(256),
});

export type CreateOrganizationDto = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationDto = z.infer<typeof updateOrganizationSchema>;
export type UpdateMemberRoleDto = z.infer<typeof updateMemberRoleSchema>;
export type CreateInvitationDto = z.infer<typeof createInvitationSchema>;
export type InvitationTokenDto = z.infer<typeof invitationTokenSchema>;
