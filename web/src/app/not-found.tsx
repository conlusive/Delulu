import Link from "next/link";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";

export default function NotFound() {
  return (
    <>
      <Header />
      <main className="shell flex flex-1 flex-col items-start gap-6 py-24">
        <h1 className="display text-4xl sm:text-6xl">Сторінки немає</h1>
        <p className="text-muted">Перевірте адресу. Можливо, подію прибрали з афіші.</p>
        <Link href="/events" className="btn btn-primary">
          До афіші
        </Link>
      </main>
      <Footer />
    </>
  );
}
