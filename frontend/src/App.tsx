import { Route, Routes } from "react-router-dom";
import InstagramSection from "./components/InstagramSection.tsx";
import CancelReservation from "./pages/CancelReservation.tsx";

function Home() {
  return (
    <>
      <main className="flex min-h-screen flex-col items-center justify-center gap-6 text-center">
        <h1 className="text-7xl">les sudettes</h1>
        <p className="font-script text-3xl">ceci est un test</p>
        <div className="flex gap-3">
          <button className="btn-primary">Réserver</button>
          <button className="btn-secondary">Découvrir nos événements</button>
        </div>
      </main>
      <InstagramSection />
    </>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      {/* Lien envoyé au client après sa réservation */}
      <Route path="/annuler/:token" element={<CancelReservation />} />
    </Routes>
  );
}
