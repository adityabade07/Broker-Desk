import { hash, verify } from "@node-rs/argon2";
import { z } from "zod";
export const passwordSchema = z.string().min(10, "Use at least 10 characters").max(128)
  .regex(/[a-z]/, "Add a lowercase letter").regex(/[A-Z]/, "Add an uppercase letter").regex(/\d/, "Add a number");
// algorithm 2 = Argon2id
export const hashPassword = (p: string) => hash(p, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 });
export const verifyPassword = (h: string, p: string) => verify(h, p).catch(() => false);
export const LOCK_AFTER = 5, LOCK_MINUTES = 15;
export const isLocked = (lockedUntil: Date | null, now = new Date()) => !!lockedUntil && lockedUntil > now;
