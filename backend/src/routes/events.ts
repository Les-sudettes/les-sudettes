import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireAdmin } from "../lib/auth.js";
import {
  cancelEvent,
  paidParticipants,
  refundDeadline,
  takenPlaces,
} from "../lib/cancellation.js";

export const eventsRouter = Router();

const CATEGORIES = ["SPORT", "FOOD", "SOLIDAIRE", "VOYAGE"] as const;
const STATUSES = ["DRAFT", "UPCOMING", "OPEN", "CLOSED", "CANCELLED"] as const;

// Conversion du :id de l'url en nombre
function parseId(raw: string) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// ============ Routes publiques ============

// Liste des événements visibles sur le site
eventsRouter.get("/", async (req, res) => {
  const category = z.enum(CATEGORIES).optional().safeParse(req.query.category);
  if (!category.success) return res.status(400).json({ error: "Catégorie invalide" });

  const events = await prisma.event.findMany({
    where: {
      status: { in: ["OPEN", "UPCOMING"] },
      ...(category.data && { category: category.data }),
    },
    orderBy: { start_at: "asc" },
  });
  res.json(events);
});

// ============ Routes admin ============
// (placées avant "/:slug" pour que "admin" ne soit jamais pris pour un slug)

// Tous les événements, brouillons compris
eventsRouter.get("/admin/all", requireAdmin, async (_req, res) => {
  res.json(await prisma.event.findMany({ orderBy: { start_at: "desc" } }));
});

// Événements ouverts qui n'ont pas encore assez d'inscrits payés (moins de min_participants)
eventsRouter.get("/admin/at-risk", requireAdmin, async (_req, res) => {
  const events = await prisma.event.findMany({
    where: { status: { in: ["OPEN", "UPCOMING"] }, start_at: { gt: new Date() } },
    orderBy: { start_at: "asc" },
  });

  const atRisk = [];
  for (const event of events) {
    const paid = await paidParticipants(event.id_event);
    if (paid < event.min_participants) {
      atRisk.push({
        ...event,
        paid_participants: paid,
        // à cette date, il faut décider : annuler ou maintenir (après, plus de remboursement client)
        decision_before: refundDeadline(event.start_at),
      });
    }
  }
  res.json(atRisk);
});

// ============ Détail public ============

eventsRouter.get("/:slug", async (req, res) => {
  const event = await prisma.event.findUnique({ where: { slug: req.params.slug } });
  if (!event || event.status === "DRAFT") {
    return res.status(404).json({ error: "Événement introuvable" });
  }

  const paid = await paidParticipants(event.id_event);
  res.json({
    ...event,
    remaining: event.nbr_place - (await takenPlaces(event.id_event)),
    // true = le minimum de participants n'est pas encore atteint (affiche "sous réserve")
    min_not_reached: paid < event.min_participants,
    refund_deadline: refundDeadline(event.start_at),
  });
});

// ============ Création / modification / suppression (admin) ============

// Vérification des données envoyées pour créer ou modifier un événement
const eventSchema = z.object({
  title: z.string().trim().min(1).max(150),
  slug: z.string().regex(/^[a-z0-9-]+$/, "minuscules, chiffres et tirets uniquement").max(150),
  start_at: z.coerce.date(),
  end_at: z.coerce.date().optional(),
  price: z.number().int().min(0),
  image: z.url({ protocol: /^https?$/ }).optional(),
  status: z.enum(STATUSES).default("DRAFT"),
  category: z.enum(CATEGORIES),
  description: z.string().trim().min(1).max(5000),
  lieu: z.string().trim().min(1).max(200),
  nbr_place: z.number().int().min(1),
  min_participants: z.number().int().min(1).default(5),
  level: z.string().max(100).optional(),
});

function endAfterStart(data: { start_at?: Date; end_at?: Date }) {
  return !data.start_at || !data.end_at || data.end_at > data.start_at;
}

eventsRouter.post("/", requireAdmin, async (req, res) => {
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: z.flattenError(parsed.error) });
  if (!endAfterStart(parsed.data)) return res.status(400).json({ error: "La fin doit être après le début" });

  const exists = await prisma.event.findUnique({ where: { slug: parsed.data.slug } });
  if (exists) return res.status(409).json({ error: "Un événement avec ce slug existe déjà" });

  const event = await prisma.event.create({ data: parsed.data });
  res.status(201).json(event);
});

// Modification d'un événement
eventsRouter.put("/:id", requireAdmin, async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "ID invalide" });

  // Pour annuler un événement, il faut passer par POST /:id/cancel (pour rembourser les clients)
  const parsed = eventSchema.partial().omit({ status: true }).extend({
    status: z.enum(["DRAFT", "UPCOMING", "OPEN", "CLOSED"]).optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: z.flattenError(parsed.error) });

  const exists = await prisma.event.findUnique({ where: { id_event: id } });
  if (!exists) return res.status(404).json({ error: "Événement introuvable" });
  if (exists.status === "CANCELLED") return res.status(409).json({ error: "Cet événement est annulé" });

  const start_at = parsed.data.start_at ?? exists.start_at;
  const end_at = parsed.data.end_at ?? exists.end_at ?? undefined;
  if (!endAfterStart({ start_at, end_at })) {
    return res.status(400).json({ error: "La fin doit être après le début" });
  }

  const event = await prisma.event.update({ where: { id_event: id }, data: parsed.data });
  res.json(event);
});

// Annulation d'un événement par Les Sudettes : tous les clients qui ont payé sont à rembourser
eventsRouter.post("/:id/cancel", requireAdmin, async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "ID invalide" });

  const body = z.object({ reason: z.string().trim().min(1).max(500) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Indiquez la raison de l'annulation" });

  const event = await prisma.event.findUnique({ where: { id_event: id } });
  if (!event) return res.status(404).json({ error: "Événement introuvable" });
  if (event.status === "CANCELLED") return res.status(409).json({ error: "Déjà annulé" });

  const [, toRefund, cancelled] = await cancelEvent(id, body.data.reason);
  res.json({
    message: "Événement annulé",
    reservations_to_refund: toRefund.count,
    reservations_cancelled: cancelled.count,
  });
});

// Suppression d'un événement
eventsRouter.delete("/:id", requireAdmin, async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "ID invalide" });

  // On cherche d'abord (avant, le code supprimait avant de vérifier)
  const event = await prisma.event.findUnique({
    where: { id_event: id },
    include: { _count: { select: { reservations: true } } },
  });
  if (!event) return res.status(404).json({ error: "Événement introuvable" });

  // On ne peut pas supprimer un événement qui a des réservations
  if (event._count.reservations > 0) {
    return res.status(409).json({ error: "Cet événement a des réservations : annulez-le ou passez-le en CLOSED" });
  }

  await prisma.event.delete({ where: { id_event: id } });
  res.status(204).end();
});
