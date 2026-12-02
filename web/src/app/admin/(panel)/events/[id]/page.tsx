import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/admin/ui";
import { EventForm } from "@/components/admin/EventForm";
import { getAdminEvent, listVenues, SessionExpired } from "@/lib/admin-api";
import { toFormValues } from "@/lib/admin-form";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

export default function EditEventPage({ params }: PageProps<"/admin/events/[id]">) {
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <PageHeader title="Редагування події" />
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо подію…</p>}>
        <EditEventForm params={params} />
      </Suspense>
    </div>
  );
}

async function EditEventForm({ params }: Pick<PageProps<"/admin/events/[id]">, "params">) {
  const { id: rawId } = await params;
  if (!/^[1-9]\d{0,9}$/.test(rawId)) notFound();
  const id = Number(rawId);

  const token = await requireSessionToken();
  let event;
  let venues;
  try {
    [event, venues] = await Promise.all([getAdminEvent(token, id), listVenues(token)]);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  if (event === null) notFound();
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Link href={`/admin/events/${id}/tickets`} className="btn btn-quiet">
          Квитки події
        </Link>
        <Link href={`/admin/events/new?from=${id}`} className="btn btn-quiet">
          Дублювати
        </Link>
      </div>
      <EventForm id={id} initial={toFormValues(event)} venues={venues} />
    </>
  );
}
