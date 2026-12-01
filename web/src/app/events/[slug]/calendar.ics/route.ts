import { buildIcs } from "@/lib/event-logic";
import { getEvent } from "@/lib/queries";
import { SITE } from "@/lib/site";

export async function GET(_request: Request, { params }: RouteContext<"/events/[slug]/calendar.ics">) {
  const event = await getEvent((await params).slug);
  if (!event) return new Response("Not found", { status: 404 });

  return new Response(buildIcs(event, `${SITE.url}/events/${event.slug}`), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${event.slug}.ics"`,
    },
  });
}
