import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireAdmin, randomToken } from "../lib/auth.js";
import { rateLimit } from "../lib/rateLimit.js";
import {
  REFUND_DEADLINE_HOURS,
  canBeRefunded,
  refundDeadline,
  statusAfterClientCancel,
  takenPlaces,
} from "../lib/cancellation.js";

export const reservationsRouter = Router();

const MAX_PER_RESERVATION = 10;

// ============ Créer une réservation (public) ============

const reservationSchema = z.object({
  id_event: z.number().int().positive(),
  first_name: z.string().trim().min(1).max(100),
  last_name: z.string().trim().min(1).max(100),
  email: z.email().max(200),
  quantity: z.number().int().min(1).max(MAX_PER_RESERVATION),
});

// 10 réservations max par IP toutes les 15 min (anti-spam)
reservationsRouter.post("/", rateLimit(10, 15), async (req, res) => {
  const parsed = reservationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: z.flattenError(parsed.error) });
  const data = parsed.data;

  const event = await prisma.event.findUnique({ where: { id_event: data.id_event } });
  if (!event || event.status !== "OPEN" || event.start_at <= new Date()) {
    return res.status(400).json({ error: "Cet événement n'est pas réservable" });
  }

  // Vérification des places + création en une seule transaction "Serializable" :
  // si deux personnes réservent la dernière place en même temps, une des deux est refusée.
  try {
    const reservation = await prisma.$transaction(
      async (tx) => {
        const remaining = event.nbr_place - (await takenPlaces(event.id_event, tx));
        if (remaining < data.quantity) return null;

        return tx.reservation.create({
          data: {
            ...data,
            price: event.price * data.quantity, // le prix est calculé ici, jamais envoyé par le client
            cancel_token: randomToken(),
          },
        });
      },
      { isolationLevel: "Serializable" },
    );

    if (!reservation) return res.status(409).json({ error: "Plus assez de places" });

    // TODO Stripe : créer la session de paiement ici.
    // TODO email : envoyer le lien d'annulation au client.
    res.status(201).json({
      id_reservation: reservation.id_reservation,
      status: reservation.status,
      price: reservation.price,
      cancel_url: `/annuler/${reservation.cancel_token}`,
    });
  } catch (err: unknown) {
    // P2034 = conflit entre deux réservations en même temps
    if (typeof err === "object" && err && "code" in err && err.code === "P2034") {
      return res.status(409).json({ error: "Beaucoup de demandes en même temps, réessayez" });
    }
    throw err;
  }
});

// ============ Annulation par le client (avec son lien secret) ============

const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);

// 30 essais par IP / 15 min : impossible de deviner un token au hasard
const cancelLimit = rateLimit(30, 15);

// Voir sa réservation avant d'annuler (la page affiche si on sera remboursé)
reservationsRouter.get("/cancel/:token", cancelLimit, async (req, res) => {
  const token = tokenSchema.safeParse(req.params.token);
  if (!token.success) return res.status(404).json({ error: "Réservation introuvable" });

  const r = await prisma.reservation.findUnique({
    where: { cancel_token: token.data },
    include: { event: { select: { title: true, start_at: true, lieu: true, status: true } } },
  });
  if (!r) return res.status(404).json({ error: "Réservation introuvable" });

  res.json({
    first_name: r.first_name,
    quantity: r.quantity,
    price: r.price,
    status: r.status,
    event: r.event,
    refund_deadline: refundDeadline(r.event.start_at),
    will_be_refunded: r.status === "PAID" && canBeRefunded(r.event.start_at),
    can_cancel: ["PENDING", "PAID"].includes(r.status) && r.event.start_at > new Date(),
  });
});

reservationsRouter.post("/cancel/:token", cancelLimit, async (req, res) => {
  const token = tokenSchema.safeParse(req.params.token);
  if (!token.success) return res.status(404).json({ error: "Réservation introuvable" });

  const r = await prisma.reservation.findUnique({
    where: { cancel_token: token.data },
    include: { event: true },
  });
  if (!r) return res.status(404).json({ error: "Réservation introuvable" });

  if (!["PENDING", "PAID"].includes(r.status)) {
    return res.status(409).json({ error: "Cette réservation est déjà annulée" });
  }
  if (r.event.start_at <= new Date()) {
    return res.status(409).json({ error: "L'événement a déjà commencé" });
  }

  const status = statusAfterClientCancel(r.status, r.event.start_at);
  await prisma.reservation.update({
    where: { id_reservation: r.id_reservation },
    data: { status, cancelled_at: new Date() },
  });

  res.json({
    status,
    message:
      status === "REFUND_PENDING"
        ? "Réservation annulée. Vous serez remboursé(e) sous quelques jours."
        : r.status === "PAID"
          ? `Réservation annulée. Annulation à moins de ${REFUND_DEADLINE_HOURS}h : pas de remboursement.`
          : "Réservation annulée.",
  });
});

// ============ Routes admin ============

// Liste des réservations (filtre possible : ?status=REFUND_PENDING pour voir qui rembourser)
reservationsRouter.get("/", requireAdmin, async (req, res) => {
  const STATUSES = ["PENDING", "PAID", "CANCELLED", "REFUND_PENDING", "REFUNDED"] as const;
  const status = z.enum(STATUSES).optional().safeParse(req.query.status);
  if (!status.success) return res.status(400).json({ error: "Statut invalide" });

  const reservations = await prisma.reservation.findMany({
    where: status.data ? { status: status.data } : {},
    include: { event: { select: { title: true, start_at: true } } },
    orderBy: { created_at: "desc" },
    omit: { cancel_token: true }, // inutile côté admin, et c'est un secret du client
  });
  res.json(reservations);
});

// Marquer une réservation comme remboursée (à la main en attendant Stripe)
reservationsRouter.post("/:id/refunded", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "ID invalide" });

  const r = await prisma.reservation.findUnique({ where: { id_reservation: id } });
  if (!r) return res.status(404).json({ error: "Réservation introuvable" });
  if (r.status !== "REFUND_PENDING") {
    return res.status(409).json({ error: "Cette réservation n'attend pas de remboursement" });
  }

  // TODO Stripe : appeler stripe.refunds.create({ payment_intent: ... }) ici
  const updated = await prisma.reservation.update({
    where: { id_reservation: id },
    data: { status: "REFUNDED", refunded_at: new Date() },
    omit: { cancel_token: true },
  });
  res.json(updated);
});
