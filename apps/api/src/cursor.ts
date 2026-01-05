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
  q?: string;
  status?: string;
  ownerEmail?: string;
  groupId?: string;
};

const cursorSchema = z.object({
  v: z.literal(1),
  t: z.string().min(1),
  createdAt: z.string().datetime(),
  id: z.string().uuid(),
  q: z.string().optional(),
  status: z.string().optional(),
  ownerEmail: z.string().optional(),
  groupId: z.string().uuid().optional()
});

export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

export function decodeCursor(raw: string): CursorPayload {
  const json = Buffer.from(raw, "base64url").toString("utf8");
  return cursorSchema.parse(JSON.parse(json) as unknown);
}
