/**
 * Request schemas for the notification endpoints (also feed the OpenAPI document — no drift).
 */
import { z } from "zod";
import { NOTIFICATION_CATEGORIES } from "./catalogue";

export const PAGE_SIZE = 25;

export const listQuerySchema = z.object({
  filter: z.enum(["all", "unread"]).default("all"),
  category: z.enum(NOTIFICATION_CATEGORIES).optional(),
  /** Keyset cursor: `<created_at ISO>_<id>` of the last item of the previous page. */
  before: z.string().regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z_[0-9a-f-]{36}$/).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(PAGE_SIZE),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

export const markSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(100).optional(),
    all: z.literal(true).optional(),
    read: z.boolean().default(true),
  })
  .refine((v) => Boolean(v.ids) !== Boolean(v.all), { message: "Provide either ids or all" });

export const preferenceSchema = z.object({ category: z.enum(NOTIFICATION_CATEGORIES), enabled: z.boolean() });
