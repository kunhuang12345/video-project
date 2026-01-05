import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type pg from "pg";
import type { Config } from "./config.js";

const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: {
    cost?: number;
    blockSize?: number;
    parallelization?: number;
    maxmem?: number;
  }
) => Promise<Buffer>;

const SCRYPT_COST = 16_384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;
const SCRYPT_KEY_LEN = 32;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, SCRYPT_KEY_LEN, {
    cost: SCRYPT_COST,
    blockSize: SCRYPT_BLOCK_SIZE,
    parallelization: SCRYPT_PARALLELIZATION
  });

  return ["scrypt", String(SCRYPT_COST), String(SCRYPT_BLOCK_SIZE), String(SCRYPT_PARALLELIZATION), salt.toString("base64url"), derived.toString("base64url")].join(
    "$"
  );
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const parts = stored.split("$");
    if (parts.length !== 6) return false;
    const [scheme, costRaw, blockSizeRaw, parallelizationRaw, saltB64, hashB64] = parts;
    if (scheme !== "scrypt") return false;

    const cost = Number(costRaw);
    const blockSize = Number(blockSizeRaw);
    const parallelization = Number(parallelizationRaw);
    if (!Number.isInteger(cost) || !Number.isInteger(blockSize) || !Number.isInteger(parallelization)) return false;
    if (cost <= 0 || blockSize <= 0 || parallelization <= 0) return false;

    const salt = Buffer.from(saltB64, "base64url");
    const expected = Buffer.from(hashB64, "base64url");
    if (!salt.length || !expected.length) return false;

    const derived = await scrypt(password, salt, expected.length, { cost, blockSize, parallelization });
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  // Opaque token for bearer auth. Store only a hash in DB.
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function bootstrapAuthIfEnabled(pool: pg.Pool, config: Config): Promise<void> {
  if (!config.authBootstrap) return;
  if (!config.authBootstrapEmail || !config.authBootstrapPassword) return;

  const email = normalizeEmail(config.authBootstrapEmail);

  const { rows } = await pool.query<{ id: string; is_admin: boolean }>(
    `SELECT id, is_admin FROM users WHERE email = $1 LIMIT 1`,
    [email]
  );
  const existing = rows[0];
  if (existing) {
    if (config.authBootstrapIsAdmin && !existing.is_admin) {
      await pool.query(`UPDATE users SET is_admin = true, updated_at = now() WHERE id = $1`, [existing.id]);
    }
    return;
  }

  const userId = randomUUID();
  const passwordHash = await hashPassword(config.authBootstrapPassword);
  const isAdmin = config.authBootstrapIsAdmin;

  await pool.query(
    `
      INSERT INTO users (id, email, password_hash, is_admin)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (email) DO NOTHING
    `,
    [userId, email, passwordHash, isAdmin]
  );
}
