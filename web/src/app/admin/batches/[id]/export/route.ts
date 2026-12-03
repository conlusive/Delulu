import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { getBatch, getMe, SessionExpired } from "@/lib/admin-api";
import { csvCell } from "@/lib/admin-logic";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";
import { SITE } from "@/lib/site";

/** The links of one batch as a CSV, to send to a promoter or merge into a printed design. */
export async function GET(_request: NextRequest, context: RouteContext<"/admin/batches/[id]/export">): Promise<Response> {
  const { id: rawId } = await context.params;
  if (!/^[1-9]\d{0,9}$/.test(rawId)) return new Response("Not found", { status: 404 });
  const token = await requireSessionToken();

  let role;
  let batch;
  try {
    role = (await getMe(token)).role;
    batch = role === "admin" ? await getBatch(token, Number(rawId)) : null;
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    console.error("Exporting a batch failed", error);
    return new Response("Не вдалося завантажити пакет.", { status: 502 });
  }
  // The codes are the tickets themselves: only a manager may have them.
  if (role !== "admin") return new Response("Forbidden", { status: 403 });
  if (batch === null) return new Response("Not found", { status: 404 });

  const rows = batch.tickets
    .filter((ticket) => ticket.status === "valid")
    .map((ticket, index) => [index + 1, batch.label, batch.tierName, ticket.code, `${SITE.url}/t/${ticket.code}`]);
  const table = [["№", "Підпис", "Тип", "Код", "Посилання"], ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  return new Response(`﻿${table}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="batch-${batch.id}.csv"`,
      // The file holds working tickets: nothing may keep a copy.
      "Cache-Control": "no-store",
    },
  });
}
