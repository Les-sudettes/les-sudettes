import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { createSession, destroySession, requireAdmin, verifyPassword, hashPassword } from "../lib/auth.js";
import { rateLimit } from "../lib/rateLimit.js";

export const authRouter = Router();

const loginSchema = z.object({
  email: z.email().max(200),
  password: z.string().min(1).max(200),
});

// Faux hash utilisé quand l'email n'existe pas : la réponse prend le même temps,
// donc un pirate ne peut pas deviner quels emails ont un compte
const FAKE_HASH = hashPassword("mot-de-passe-bidon");

// 5 essais par IP toutes les 15 min (contre les robots qui testent des mots de passe)
authRouter.post("/login", rateLimit(5, 15), async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Email ou mot de passe manquant" });

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
  const ok = verifyPassword(parsed.data.password, user?.password_hash ?? FAKE_HASH);

  // Même message que l'email ou le mot de passe soit faux
  if (!user || !ok) return res.status(401).json({ error: "Identifiants incorrects" });

  // On supprime les vieilles sessions expirées de cet admin au passage
  await prisma.session.deleteMany({ where: { id_user: user.id_user, expires_at: { lt: new Date() } } });
  await createSession(res, user.id_user);
  res.json({ email: user.email, name: user.name });
});

authRouter.post("/logout", requireAdmin, async (req, res) => {
  await destroySession(req, res);
  res.status(204).end();
});

authRouter.get("/me", requireAdmin, (_req, res) => {
  res.json(res.locals.user);
});
