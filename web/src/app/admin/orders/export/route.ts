import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { listAllOrders, SessionExpired } from "@/lib/admin-api";
import { isOrderState, ordersToCsv } from "@/lib/admin-logic";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

/** The orders table as a CSV for the accountant, with the filters of the orders page. */
export async function GET(request: NextRequest): Promise<Response> {
  const token = await requireSessionToken();
  const params = request.nextUrl.searchParams;
  const status = params.get("status") ?? undefined;
  const event = Number(params.get("event"));

  let list;
  try {
    list = await listAllOrders(token, {
      status: isOrderState(status) ? status : undefined,
      q: params.get("q")?.trim().slice(0, 100) || undefined,
      eventId: Number.isSafeInteger(event) && event > 0 ? event : undefined,
      refund: params.get("refund") === "1",
    });
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    console.error("Exporting orders failed", error);
    return new Response("Не вдалося завантажити замовлення.", { status: 502 });
  }

  const day = new Date().toISOString().slice(0, 10);
  return new Response(ordersToCsv(list.orders, list.truncated), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="orders-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
