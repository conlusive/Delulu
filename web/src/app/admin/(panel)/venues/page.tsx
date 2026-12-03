import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/admin/ui";
import { VenueForm } from "@/components/admin/VenueForm";
import { listVenues, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

export default function AdminVenuesPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <PageHeader title="Майданчики" description="Клуби й локації, які обираються в події." />
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо…</p>}>
        <Venues />
      </Suspense>
    </div>
  );
}

async function Venues() {
  const token = await requireSessionToken();
  let venues;
  try {
    venues = await listVenues(token);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }

  return (
    <>
      <section className="card flex flex-col gap-4 p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Новий майданчик</h2>
        <VenueForm venue={null} />
      </section>
      {venues.map((venue) => (
        <details key={venue.id} className="group card">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 [&::-webkit-details-marker]:hidden">
            <span className="flex flex-col">
              <span className="font-semibold">{venue.name}</span>
              <span className="text-sm text-muted">{venue.address}</span>
            </span>
            <span className="text-sm text-muted group-open:hidden">Змінити</span>
          </summary>
          <div className="border-t border-line p-5">
            <VenueForm venue={venue} />
          </div>
        </details>
      ))}
    </>
  );
}
