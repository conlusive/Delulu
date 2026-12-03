import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ScanConsole } from "@/components/admin/ScanConsole";
import { getEntry, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

export default function ScanPage({ params }: PageProps<"/admin/scan/[id]">) {
  return (
    <Suspense fallback={<p role="status" className="text-muted">Завантажуємо вхід…</p>}>
      <Entry params={params} />
    </Suspense>
  );
}

async function Entry({ params }: Pick<PageProps<"/admin/scan/[id]">, "params">) {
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
      <div className="flex flex-col gap-1">
        <Link href="/admin/scan" className="text-sm text-muted underline">
          Усі події
        </Link>
        <h1 className="text-2xl">{entry.title}</h1>
      </div>
      <ScanConsole eventId={eventId} initial={entry} />
    </>
  );
}
