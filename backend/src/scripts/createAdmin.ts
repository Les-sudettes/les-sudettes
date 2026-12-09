// Crée (ou met à jour) un compte admin.
// Usage, depuis la racine du projet :  npm run admin:create
// Le script demande l'email et le mot de passe (rien n'est écrit dans le code).
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { prisma } from "../lib/prisma.js";
import { hashPassword } from "../lib/auth.js";

const rl = createInterface({ input: stdin, output: stdout });

const email = (await rl.question("Email de l'admin : ")).trim().toLowerCase();
const name = (await rl.question("Prénom (facultatif) : ")).trim();
const password = await rl.question("Mot de passe (12 caractères minimum) : ");
rl.close();

if (!email.includes("@")) {
  console.error("Email invalide");
  process.exit(1);
}
if (password.length < 12) {
  console.error("Mot de passe trop court (12 caractères minimum)");
  process.exit(1);
}

const password_hash = hashPassword(password);
await prisma.user.upsert({
  where: { email },
  update: { password_hash, ...(name && { name }) },
  create: { email, password_hash, name: name || null },
});

// Si le mot de passe a changé, on déconnecte toutes les anciennes sessions
await prisma.session.deleteMany({ where: { user: { email } } });

console.log(`Admin ${email} prêt ✔`);
await prisma.$disconnect();
