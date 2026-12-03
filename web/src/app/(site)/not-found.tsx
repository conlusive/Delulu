import Link from "next/link";

/** For notFound() inside the public pages: the site layout already draws the header and footer. */
export default function SiteNotFound() {
  return (
    <div className="shell flex flex-col items-start gap-6 py-24">
      <h1 className="display text-4xl sm:text-6xl">Сторінки немає</h1>
      <p className="text-muted">Перевірте адресу. Можливо, подію прибрали з афіші.</p>
      <Link href="/events" className="btn btn-primary">
        До афіші
      </Link>
    </div>
  );
}
