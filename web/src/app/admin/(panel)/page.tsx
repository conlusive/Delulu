import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { listAdminEvents, SessionExpired } from "@/lib/admin-api";
import { requireSessionToken, LOGIN_PATH } from "@/lib/admin-session";
import { STATUS_LABEL } from "@/lib/admin-types";
import { formatLongDate, formatTime } from "@/lib/event-logic";

export default function AdminHomePage() {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl">Події</h1>
        <Link href="/admin/events/new" className="btn btn-primary">
          Нова подія
        </Link>
      </div>
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо події…</p>}>
        <EventTable />
      </Suspense>
    </div>
  );
}

async function EventTable() {
  const token = await requireSessionToken();
  let events;
  try {
    events = await listAdminEvents(token);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }

  if (events.length === 0) {
    return <p className="text-muted">Подій ще немає. Створіть першу.</p>;
  }

  return (
    <ul className="flex flex-col divide-y divide-line border-y border-line">
      {events.map((event) => (
        <li key={event.id}>
          <Link
            href={`/admin/events/${event.id}`}
            className="grid gap-x-6 gap-y-1 py-4 hover:bg-surface sm:grid-cols-[1fr_auto] sm:px-3"
          >
            <span className="flex flex-col">
              <span className="font-semibold">
                №{event.routeNumber} · {event.title}
              </span>
              <span className="text-sm text-muted">
                {formatLongDate(event.startsAt)}, {formatTime(event.startsAt)} · {event.venueName}
              </span>
            </span>
            <span className="text-sm text-muted sm:self-center">{STATUS_LABEL[event.status]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
