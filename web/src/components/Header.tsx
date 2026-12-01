import Link from "next/link";
import { SITE } from "@/lib/site";

export function Header() {
  return (
    <header className="border-b border-line">
      <div className="shell flex flex-wrap items-center justify-between gap-3 py-4">
        <Link href="/" className="font-display text-3xl font-black uppercase">
          {SITE.name}
        </Link>
        <nav className="flex gap-5 text-sm font-medium">
          <Link href="/events" className="hover:text-signal">
            Афіша
          </Link>
          <Link href="/#passport" className="hover:text-signal">
            Паспорт
          </Link>
          <Link href="/#faq" className="hover:text-signal">
            Питання
          </Link>
        </nav>
      </div>
    </header>
  );
}
