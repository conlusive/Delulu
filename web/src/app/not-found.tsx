import Link from "next/link";

export default function NotFound() {
  return (
    <div className="shell flex flex-col items-start gap-6 py-24">
      <h1 className="text-7xl">Тут немає зупинки</h1>
      <p className="text-mute">Такої сторінки не існує або подію прибрали.</p>
      <Link href="/events" className="pill pill-primary">
        До афіші
      </Link>
    </div>
  );
}
