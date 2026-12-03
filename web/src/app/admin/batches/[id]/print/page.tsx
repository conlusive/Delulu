import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { Suspense } from "react";
import { PrintButton } from "@/components/admin/PrintButton";
import { getBatch, getMe, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

export const metadata: Metadata = { title: "Пакет квитків" };

export default function PrintBatchPage({ params }: PageProps<"/admin/batches/[id]/print">) {
  return (
    <Suspense fallback={<p role="status" className="p-6 text-muted">Готуємо квитки…</p>}>
      <Sheet params={params} />
    </Suspense>
  );
}

async function Sheet({ params }: Pick<PageProps<"/admin/batches/[id]/print">, "params">) {
  const { id: rawId } = await params;
  if (!/^[1-9]\d{0,9}$/.test(rawId)) notFound();

  const token = await requireSessionToken();
  let batch;
  try {
    // The codes are the tickets themselves: only a manager may see them, never a scanner account.
    if ((await getMe(token)).role !== "admin") redirect("/admin/scan");
    batch = await getBatch(token, Number(rawId));
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  if (batch === null) notFound();

  const live = batch.tickets.filter((ticket) => ticket.status === "valid");
  // Black on white with a quiet margin: scanners need the contrast whatever the page theme is.
  const codes = await Promise.all(
    live.map(async (ticket) => ({
      ...ticket,
      qr: await QRCode.toDataURL(ticket.code, { margin: 2, width: 280, errorCorrectionLevel: "M" }),
    })),
  );

  return (
    <div className="min-h-screen bg-white p-4 text-black sm:p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-semibold">
            {batch.label}: {live.length} квитків
          </h1>
          <p className="text-sm text-neutral-600">
            {batch.eventTitle} · {batch.tierName}. Кожен QR працює один раз: не копіюйте й не показуйте сторонім.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PrintButton />
          <a href={`/admin/batches/${batch.id}/export`} className="btn btn-quiet">
            CSV із посиланнями
          </a>
          <Link href="/admin/events" className="btn btn-quiet">
            До подій
          </Link>
        </div>
      </div>
      {codes.length === 0 ? (
        <p>У пакеті немає дійсних квитків.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3">
          {codes.map((ticket, index) => (
            <li
              key={ticket.id}
              className="flex break-inside-avoid flex-col items-center gap-1 rounded-lg border border-neutral-300 p-3 text-center"
            >
              {/* A data URL generated on the server: there is nothing for the image optimizer to do. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ticket.qr} alt={`QR-код квитка ${index + 1}`} width={140} height={140} className="size-35" />
              <p className="text-sm font-semibold">{batch.eventTitle}</p>
              <p className="text-xs">
                {batch.tierName} · {batch.label} · №{index + 1}
              </p>
              <p className="font-mono text-[10px] break-all text-neutral-600">{ticket.code}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
