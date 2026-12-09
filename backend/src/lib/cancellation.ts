import { prisma } from "./prisma.js";

// ---------- Règles d'annulation des Sudettes ----------
// - Le client peut annuler lui-même avec le lien reçu après sa réservation.
// - Annulation au moins 48h avant le début : remboursé.
// - Annulation à moins de 48h : la place est libérée mais pas de remboursement.
// - Si l'événement a moins de 5 inscrits (min_participants), Les Sudettes peuvent l'annuler :
//   tout le monde est remboursé.

export const REFUND_DEADLINE_HOURS = 48;
export const HOLD_MINUTES = 15; // une réservation non payée bloque les places 15 min

// Date limite pour être remboursé = début de l'événement - 48h
export function refundDeadline(start_at: Date): Date {
  return new Date(start_at.getTime() - REFUND_DEADLINE_HOURS * 3600_000);
}

export function canBeRefunded(start_at: Date, now = new Date()): boolean {
  return now <= refundDeadline(start_at);
}

// Places déjà prises : réservations payées + réservations en attente de moins de 15 min
// "db" permet de l'utiliser dans une transaction (on passe "tx" au lieu de "prisma")
export async function takenPlaces(
  id_event: number,
  db: Pick<typeof prisma, "reservation"> = prisma,
): Promise<number> {
  const holdLimit = new Date(Date.now() - HOLD_MINUTES * 60_000);
  const taken = await db.reservation.aggregate({
    _sum: { quantity: true },
    where: {
      id_event,
      OR: [{ status: "PAID" }, { status: "PENDING", created_at: { gt: holdLimit } }],
    },
  });
  return taken._sum.quantity ?? 0;
}

// Nombre de personnes qui ont vraiment payé (sert pour le minimum de 5)
export async function paidParticipants(id_event: number): Promise<number> {
  const paid = await prisma.reservation.aggregate({
    _sum: { quantity: true },
    where: { id_event, status: "PAID" },
  });
  return paid._sum.quantity ?? 0;
}

// Ce qui arrive à une réservation quand le CLIENT annule
export function statusAfterClientCancel(
  current: string,
  start_at: Date,
): "CANCELLED" | "REFUND_PENDING" {
  if (current === "PAID" && canBeRefunded(start_at)) return "REFUND_PENDING";
  return "CANCELLED"; // pas encore payée, ou trop tard pour être remboursé
}

// Quand Les Sudettes annulent l'événement : tout le monde est remboursé
export async function cancelEvent(id_event: number, reason: string) {
  const now = new Date();
  return prisma.$transaction([
    prisma.event.update({
      where: { id_event },
      data: { status: "CANCELLED", cancel_reason: reason },
    }),
    // Ceux qui ont payé : remboursement à faire
    prisma.reservation.updateMany({
      where: { id_event, status: "PAID" },
      data: { status: "REFUND_PENDING", cancelled_at: now },
    }),
    // Ceux qui n'avaient pas encore payé : simplement annulé
    prisma.reservation.updateMany({
      where: { id_event, status: "PENDING" },
      data: { status: "CANCELLED", cancelled_at: now },
    }),
  ]);
}
