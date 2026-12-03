import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { listDoorEvents, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";
import { formatLongDate, formatTime } from "@/lib/event-logic";

export default function DoorEventsPage() {
  return (
    <>
      <h1 className="text-2xl">Вхід</h1>
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо події…</p>}>
        <DoorEvents />
      </Suspense>
    </>
  );
}

async function DoorEvents() {
  const token = await requireSessionToken();
  let events;
  try {
    events = await listDoorEvents(token);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  if (events.length === 0) {
    return <p className="text-muted">Найближчих опублікованих подій немає.</p>;
  }
  return (
    <ul className="flex flex-col divide-y divide-line border-y border-line">
      {events.map((event) => (
        <li key={event.id}>
          <Link href={`/admin/scan/${event.id}`} className="flex min-h-14 flex-col justify-center gap-0.5 py-3 hover:bg-fg/[0.03]">
            <span className="font-semibold">{event.title}</span>
            <span className="text-sm text-muted">
              {formatLongDate(event.startsAt)}, {formatTime(event.startsAt)} · {event.venueName}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
