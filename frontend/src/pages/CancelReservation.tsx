import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { formatDateTime, formatPrice } from "../lib/format.ts";

type ReservationInfo = {
  first_name: string;
  quantity: number;
  price: number;
  status: string;
  event: { title: string; start_at: string; lieu: string; status: string };
  refund_deadline: string;
  will_be_refunded: boolean;
  can_cancel: boolean;
};

// Page ouverte avec le lien d'annulation : /annuler/<token>
export default function CancelReservation() {
  const { token } = useParams();
  const [info, setInfo] = useState<ReservationInfo | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch(`/api/reservations/cancel/${token}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Réservation introuvable");
        setInfo(data);
      })
      .catch((err: Error) => setError(err.message));
  }, [token]);

  async function cancel() {
    setLoading(true);
    const res = await fetch(`/api/reservations/cancel/${token}`, { method: "POST" });
    const data = await res.json();
    setLoading(false);
    if (res.ok) setDone(data.message);
    else setError(data.error ?? "Impossible d'annuler");
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-4 py-12">
      <div className="card p-8">
        <h1 className="text-3xl">Annuler ma réservation</h1>

        {error && <p className="mt-6 rounded-lg bg-rose p-4">{error}</p>}
        {done && <p className="mt-6 rounded-lg bg-rose p-4">{done}</p>}

        {info && !done && (
          <>
            <p className="mt-6">Bonjour {info.first_name},</p>
            <ul className="mt-4 space-y-1">
              <li><strong>{info.event.title}</strong></li>
              <li>{formatDateTime(info.event.start_at)}</li>
              <li>{info.event.lieu}</li>
              <li>{info.quantity} place(s) – {formatPrice(info.price)}</li>
            </ul>

            {info.event.status === "CANCELLED" && (
              <p className="mt-6 rounded-lg bg-rose p-4">
                Cet événement a été annulé par Les Sudettes. Vous serez remboursé(e).
              </p>
            )}

            {info.can_cancel && info.event.status !== "CANCELLED" && (
              <>
                <p className="mt-6 rounded-lg bg-rose-light p-4 text-sm">
                  {info.will_be_refunded
                    ? `Vous serez remboursé(e) si vous annulez avant le ${formatDateTime(info.refund_deadline)} (48h avant l'événement).`
                    : info.status === "PAID"
                      ? "Attention : il reste moins de 48h avant l'événement, l'annulation ne sera pas remboursée."
                      : "Votre réservation n'est pas encore payée, vous pouvez l'annuler sans frais."}
                </p>
                <button className="btn-primary mt-6" onClick={cancel} disabled={loading}>
                  {loading ? "Annulation…" : "Confirmer l'annulation"}
                </button>
              </>
            )}

            {!info.can_cancel && info.event.status !== "CANCELLED" && (
              <p className="mt-6">Cette réservation ne peut plus être annulée.</p>
            )}
          </>
        )}

        <Link to="/" className="mt-8 block text-sm underline">Retour au site</Link>
      </div>
    </main>
  );
}
