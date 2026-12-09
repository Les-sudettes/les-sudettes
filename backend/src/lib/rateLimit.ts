import type { Request, Response, NextFunction } from "express";

// Limiteur de requêtes très simple, gardé en mémoire.
// Exemple : rateLimit(5, 15) = 5 requêtes max par IP toutes les 15 minutes.
// Ça bloque les robots qui essaient des milliers de mots de passe ou qui spamment les formulaires.
export function rateLimit(max: number, minutes: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip ?? "inconnue";
    const now = Date.now();
    const entry = hits.get(ip);

    // Première requête ou fenêtre terminée : on remet le compteur à zéro
    if (!entry || entry.resetAt < now) {
      hits.set(ip, { count: 1, resetAt: now + minutes * 60_000 });
      return next();
    }

    entry.count++;
    if (entry.count > max) {
      const waitSeconds = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(waitSeconds));
      return res.status(429).json({ error: "Trop de tentatives, réessayez plus tard" });
    }
    next();
  };
}
