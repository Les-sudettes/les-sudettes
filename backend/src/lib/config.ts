import "dotenv/config";

// Toute la config du serveur au même endroit.
// Si une variable obligatoire manque, le serveur refuse de démarrer (mieux qu'un bug plus tard).

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variable ${name} manquante dans backend/.env (voir backend/.env.example)`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  isProd: process.env.NODE_ENV === "production",
  databaseUrl: required("DATABASE_URL"),
  frontendUrl: process.env.FRONTEND_URL ?? "http://localhost:5173",
  instagramToken: process.env.INSTAGRAM_ACCESS_TOKEN ?? "",
};
