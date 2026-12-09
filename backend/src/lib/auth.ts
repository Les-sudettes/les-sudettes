import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { prisma } from "./prisma.js";
import { config } from "./config.js";

export const SESSION_COOKIE = "sudettes_session";
const SESSION_DAYS = 7;

// ---------- Mots de passe ----------
// On ne stocke jamais le mot de passe, seulement "sel:hash" (scrypt, inclus dans Node).

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = scryptSync(password, salt, 64);
  const real = Buffer.from(hash, "hex");
  // timingSafeEqual : la comparaison prend toujours le même temps (pas d'indice pour un pirate)
  return real.length === test.length && timingSafeEqual(real, test);
}

// ---------- Sessions ----------

export function randomToken(): string {
  return randomBytes(32).toString("hex");
}

// En base on garde le hash du token : si la base fuit, les cookies volés ne servent à rien
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(res: Response, id_user: number) {
  const token = randomToken();
  const expires_at = new Date(Date.now() + SESSION_DAYS * 24 * 3600_000);
  await prisma.session.create({ data: { token_hash: hashToken(token), id_user, expires_at } });

  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,          // le JavaScript de la page ne peut pas lire le cookie
    secure: config.isProd,   // HTTPS obligatoire en production
    sameSite: "strict",      // le cookie n'est pas envoyé depuis un autre site (anti-CSRF)
    expires: expires_at,
    path: "/api",
  });
}

export async function destroySession(req: Request, res: Response) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    await prisma.session.deleteMany({ where: { token_hash: hashToken(token) } });
  }
  res.clearCookie(SESSION_COOKIE, { path: "/api" });
}

// Middleware à mettre devant toutes les routes admin
export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return res.status(401).json({ error: "Connexion requise" });

  const session = await prisma.session.findUnique({
    where: { token_hash: hashToken(token) },
    include: { user: true },
  });

  if (!session || session.expires_at < new Date()) {
    return res.status(401).json({ error: "Session expirée, reconnectez-vous" });
  }

  res.locals.user = { id_user: session.user.id_user, email: session.user.email, name: session.user.name };
  next();
}
