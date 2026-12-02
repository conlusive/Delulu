import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/admin/ui";
import { EventForm } from "@/components/admin/EventForm";
import { getAdminEvent, listAdminEvents, listVenues, SessionExpired } from "@/lib/admin-api";
import { copyValues, emptyFormValues } from "@/lib/admin-form";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

export default function NewEventPage({ searchParams }: PageProps<"/admin/events/new">) {
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <PageHeader title="Нова подія" />
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо форму…</p>}>
        <NewEventForm searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewEventForm({ searchParams }: Pick<PageProps<"/admin/events/new">, "searchParams">) {
  const { from } = await searchParams;
  const sourceId = Number(Array.isArray(from) ? from[0] : from);
  const token = await requireSessionToken();
  let venues;
  let nextRoute = 1;
  let copy = null;
  try {
    venues = await listVenues(token);
    const events = await listAdminEvents(token);
    nextRoute = Math.max(0, ...events.map((event) => event.routeNumber)) + 1;
    if (Number.isSafeInteger(sourceId) && sourceId > 0) copy = await getAdminEvent(token, sourceId);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  return (
    <>
      {copy && (
        <p className="text-sm text-muted">
          Копія події «{copy.title}»: дату, адресу сторінки й статус змініть перед збереженням.
        </p>
      )}
      <EventForm id={null} initial={copy ? copyValues(copy, nextRoute) : emptyFormValues(nextRoute)} venues={venues} />
    </>
  );
}
