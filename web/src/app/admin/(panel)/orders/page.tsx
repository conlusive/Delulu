import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OrderRow } from "@/components/admin/OrderRow";
import { listAllOrders, SessionExpired } from "@/lib/admin-api";
import { isOrderState, ORDER_LABEL, ORDER_TABS } from "@/lib/admin-logic";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

export default function AdminOrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-4xl">Замовлення</h1>
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо замовлення…</p>}>
        <Orders searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function Orders({ searchParams }: Pick<PageProps<"/admin/orders">, "searchParams">) {
  const params = await searchParams;
  const requested = first(params.status);
  const status = isOrderState(requested) ? requested : undefined;
  const query = (first(params.q) ?? "").trim().slice(0, 100);
  const refund = first(params.refund) === "1";
  const eventParam = Number(first(params.event));
  const eventId = Number.isSafeInteger(eventParam) && eventParam > 0 ? eventParam : undefined;

  const token = await requireSessionToken();
  let list;
  try {
    list = await listAllOrders(token, { status, q: query || undefined, eventId, refund });
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }

  const keep = (extra: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged = {
      status,
      q: query || undefined,
      event: eventId ? String(eventId) : undefined,
      refund: refund ? "1" : undefined,
      ...extra,
    };
    for (const [key, value] of Object.entries(merged)) if (value) next.set(key, value);
    return next.size > 0 ? `?${next}` : "";
  };
  const total = Object.values(list.counts).reduce((sum, count) => sum + count, 0);
  const exportQuery = keep({});

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Статус замовлення" className="flex flex-wrap gap-2">
          <Link
            href={`/admin/orders${keep({ status: undefined, refund: undefined })}`}
            aria-current={status || refund ? undefined : "page"}
            className={`flex min-h-11 items-center rounded-xl border px-4 text-sm font-semibold ${
              status || refund ? "border-line hover:bg-surface" : "border-fg bg-fg text-bg"
            }`}
          >
            Усі · {total}
          </Link>
          {(list.needsRefund > 0 || refund) && (
            <Link
              href={`/admin/orders${keep({ status: undefined, refund: "1" })}`}
              aria-current={refund ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-xl border px-4 text-sm font-semibold ${
                refund ? "border-fg bg-fg text-bg" : "border-fg hover:bg-surface"
              }`}
            >
              Потрібне повернення · {list.needsRefund}
            </Link>
          )}
          {ORDER_TABS.filter((tab) => list.counts[tab] > 0 || tab === status).map((tab) => (
            <Link
              key={tab}
              href={`/admin/orders${keep({ status: tab, refund: undefined })}`}
              aria-current={tab === status ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-xl border px-4 text-sm font-semibold ${
                tab === status ? "border-fg bg-fg text-bg" : "border-line hover:bg-surface"
              }`}
            >
              {ORDER_LABEL[tab]} · {list.counts[tab]}
            </Link>
          ))}
        </nav>
        <form action="/admin/orders" className="flex gap-2">
          {status && <input type="hidden" name="status" value={status} />}
          {refund && <input type="hidden" name="refund" value="1" />}
          {eventId && <input type="hidden" name="event" value={eventId} />}
          <input
            name="q"
            defaultValue={query}
            type="search"
            maxLength={100}
            placeholder="Email або референс"
            aria-label="Пошук замовлень"
            className="field w-56"
          />
          <button type="submit" className="btn btn-quiet min-h-11 px-4 text-sm">
            Знайти
          </button>
        </form>
      </div>

      {eventId && (
        <p className="text-sm text-muted">
          Лише замовлення однієї події.{" "}
          <Link href={`/admin/orders${keep({ event: undefined })}`} className="font-semibold text-fg underline underline-offset-4">
            Показати всі
          </Link>
        </p>
      )}

      {list.orders.length === 0 ? (
        <p className="text-muted">{total === 0 ? "Замовлень ще немає." : "За цим фільтром замовлень немає."}</p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {list.orders.map((order) => (
              <OrderRow key={order.id} order={order} />
            ))}
          </ul>
          {list.truncated && (
            <p className="text-sm text-muted">Показано перші 500. Уточніть пошук або фільтр.</p>
          )}
          <p>
            <a href={`/admin/orders/export${exportQuery}`} className="btn btn-quiet min-h-11 px-4 text-sm">
              Завантажити CSV
            </a>
          </p>
        </>
      )}
    </>
  );
}
