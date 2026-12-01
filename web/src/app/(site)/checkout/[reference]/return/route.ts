import { isOrderReference } from "@/lib/orders-api";

/** The provider sends the buyer back with a POST; a browser then needs a GET page to show. */
async function redirectToStatus(
  _request: Request,
  { params }: RouteContext<"/checkout/[reference]/return">,
): Promise<Response> {
  const { reference } = await params;
  if (!isOrderReference(reference)) return new Response(null, { status: 404 });
  return new Response(null, { status: 303, headers: { Location: `/checkout/${reference}/done` } });
}

export { redirectToStatus as GET, redirectToStatus as POST };
