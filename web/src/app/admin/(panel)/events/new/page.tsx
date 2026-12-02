import { redirect } from "next/navigation";
import { Suspense } from "react";
import { EventForm } from "@/components/admin/EventForm";
import { listAdminEvents, listVenues, SessionExpired } from "@/lib/admin-api";
import { emptyFormValues } from "@/lib/admin-form";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

export default function NewEventPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <h1 className="text-4xl">Нова подія</h1>
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо форму…</p>}>
        <NewEventForm />
      </Suspense>
    </div>
  );
}

async function NewEventForm() {
  const token = await requireSessionToken();
  let venues;
  let nextRoute = 1;
  try {
    venues = await listVenues(token);
    const events = await listAdminEvents(token);
    nextRoute = Math.max(0, ...events.map((event) => event.routeNumber)) + 1;
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  return <EventForm id={null} initial={emptyFormValues(nextRoute)} venues={venues} />;
}
