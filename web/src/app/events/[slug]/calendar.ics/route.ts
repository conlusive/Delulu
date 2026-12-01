import { buildIcs } from "@/lib/event-logic";
import { EVENTS, findEvent } from "@/lib/events";
import { SITE } from "@/lib/site";

export function generateStaticParams() {
  return EVENTS.map((event) => ({ slug: event.slug }));
}

export async function GET(_request: Request, { params }: RouteContext<"/events/[slug]/calendar.ics">) {
  const event = findEvent((await params).slug);
  if (!event) return new Response("Not found", { status: 404 });

  return new Response(buildIcs(event, `${SITE.url}/events/${event.slug}`), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${event.slug}.ics"`,
    },
  });
}
