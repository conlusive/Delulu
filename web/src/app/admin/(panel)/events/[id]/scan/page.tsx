import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ScanConsole } from "@/components/admin/ScanConsole";
import { getEntry, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

export default function ScanPage({ params }: PageProps<"/admin/events/[id]/scan">) {
  return (
    <div className="flex max-w-xl flex-col gap-8">
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо вхід…</p>}>
        <Entry params={params} />
      </Suspense>
    </div>
  );
}

async function Entry({ params }: Pick<PageProps<"/admin/events/[id]/scan">, "params">) {
  const { id: rawId } = await params;
  if (!/^[1-9]\d{0,9}$/.test(rawId)) notFound();
  const eventId = Number(rawId);

  const token = await requireSessionToken();
  let entry;
  try {
    entry = await getEntry(token, eventId);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  if (entry === null) notFound();

  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href={`/admin/events/${eventId}/tickets`} className="text-sm text-muted underline">
          Квитки події
        </Link>
        <h1 className="text-2xl sm:text-3xl">Вхід: {entry.title}</h1>
      </div>
      <ScanConsole eventId={eventId} initial={entry} />
    </>
  );
}
