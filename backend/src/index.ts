import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { config } from "./lib/config.js";
import { rateLimit } from "./lib/rateLimit.js";
import { eventsRouter } from "./routes/events.js";
import { reservationsRouter } from "./routes/reservations.js";
import { authRouter } from "./routes/auth.js";
import { instagramRouter } from "./routes/instagram.js";

const app = express();

// En ligne, le site est derrière un proxy (Render, Vercel…) : nécessaire pour avoir la vraie IP
if (config.isProd) app.set("trust proxy", 1);

// Middlewares de sécurité
app.use(helmet()); // en-têtes HTTP de sécurité
app.use(cors({ origin: config.frontendUrl, credentials: true })); // seul notre front peut appeler l'API
app.use(express.json({ limit: "20kb" })); // refuse les requêtes énormes
app.use(cookieParser());
app.use("/api", rateLimit(300, 15)); // 300 requêtes / 15 min par IP sur toute l'API

// Routes
app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.use("/api/auth", authRouter);
app.use("/api/events", eventsRouter);
app.use("/api/reservations", reservationsRouter);
app.use("/api/instagram", instagramRouter);

// Route inconnue
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Route introuvable" });
});

// Si une route plante, on renvoie une erreur propre (sans montrer les détails au visiteur)
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // JSON mal formé ou trop gros envoyé par le client
  if (typeof err === "object" && err && "type" in err) {
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "JSON invalide" });
    if (err.type === "entity.too.large") return res.status(413).json({ error: "Requête trop grosse" });
  }
  console.error(err);
  res.status(500).json({ error: "Erreur serveur" });
});

// Démarrage du serveur
app.listen(config.port, () => {
  console.log(`API Sudettes sur http://localhost:${config.port}`);
});
