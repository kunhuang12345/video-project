import { z } from "zod";

export const MAX_LIMIT = 200;

export function parseLimit(raw: unknown, fallback: number): number {
  if (raw === undefined) return fallback;
  const parsed = z.coerce.number().int().positive().parse(raw);
  return Math.min(parsed, MAX_LIMIT);
}

export type CursorPayload = {
  v: 1;
  t: string;
  createdAt: string;
  id: string;
  position?: number;
  sort?: "new" | "views" | "likes";
  viewCount?: number;
  likeCount?: number;
  unwatched?: boolean;
  q?: string;
  lastSeenAt?: string;
  status?: string;
  publishRequestStatus?: "any" | "publish_requested" | "unpublish_requested" | "rejected";
  action?: string;
  targetType?: string;
  moderation?: "all" | "hidden";
  duration?: "short" | "medium" | "long";
  uploaded?: "today" | "week" | "month" | "year";
  publishedWithinDays?: number;
  ownerEmail?: string;
  userId?: string;
  creatorUserId?: string;
  tag?: string;
  groupId?: string;
};

const cursorSchema = z.object({
  v: z.literal(1),
  t: z.string().min(1),
  createdAt: z.string().datetime(),
  id: z.string().uuid(),
  position: z.number().int().nonnegative().optional(),
  sort: z.enum(["new", "views", "likes"]).optional(),
  viewCount: z.number().int().nonnegative().optional(),
  likeCount: z.number().int().nonnegative().optional(),
  unwatched: z.boolean().optional(),
  q: z.string().optional(),
  lastSeenAt: z.string().datetime().optional(),
  status: z.string().optional(),
  publishRequestStatus: z.enum(["any", "publish_requested", "unpublish_requested", "rejected"]).optional(),
  action: z.string().min(1).optional(),
  targetType: z.string().min(1).optional(),
  moderation: z.enum(["all", "hidden"]).optional(),
  duration: z.enum(["short", "medium", "long"]).optional(),
  uploaded: z.enum(["today", "week", "month", "year"]).optional(),
  publishedWithinDays: z.number().int().positive().optional(),
  ownerEmail: z.string().optional(),
  userId: z.string().uuid().optional(),
  creatorUserId: z.string().uuid().optional(),
  tag: z.string().min(1).optional(),
  groupId: z.string().uuid().optional()
});

export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

export function decodeCursor(raw: string): CursorPayload {
  const json = Buffer.from(raw, "base64url").toString("utf8");
  return cursorSchema.parse(JSON.parse(json) as unknown);
}
