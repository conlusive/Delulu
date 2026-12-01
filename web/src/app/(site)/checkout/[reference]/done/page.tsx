import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { OrderRefresh } from "@/components/OrderRefresh";
import { getOrder, isOrderReference, type OrderStatus } from "@/lib/orders-api";

export const metadata: Metadata = {
  title: "Статус замовлення",
  robots: { index: false, follow: false },
};

const MESSAGES: Record<OrderStatus, { title: string; text: string }> = {
  pending: { title: "Чекаємо підтвердження банку", text: "Сторінка оновиться сама, зазвичай це кілька секунд." },
  paid: { title: "Оплачено, квитки готові", text: "Квитки з QR-кодом чекають в акаунті. Лист на пошту теж має надійти; якщо його немає, шукайте квитки в акаунті." },
  expired: { title: "Час на оплату минув", text: "Квитки повернулися в продаж. Якщо гроші списано, вони повернуться автоматично, або напишіть нам." },
  declined: { title: "Оплату відхилено", text: "Гроші не списано. Спробуйте ще раз або іншою карткою." },
  refund_needed: { title: "Оплату отримано, але квитків не лишилось", text: "Ми повернемо гроші вручну. Якщо цього не станеться за кілька днів, напишіть нам." },
  refunded: { title: "Гроші повернуто", text: "Квитки скасовано, кошти повернуться на картку." },
};

export default function DonePage({ params }: PageProps<"/checkout/[reference]/done">) {
  return (
    <div className="shell flex max-w-md flex-col gap-6 py-16 sm:py-24">
      <Suspense fallback={<p role="status" className="text-muted">Перевіряємо замовлення…</p>}>
        <DoneBody params={params} />
      </Suspense>
    </div>
  );
}

async function DoneBody({ params }: Pick<PageProps<"/checkout/[reference]/done">, "params">) {
  const { reference } = await params;
  if (!isOrderReference(reference)) notFound();
  const order = await getOrder(reference);
  if (order === null) notFound();
  const message = MESSAGES[order.status];

  return (
    <>
      {order.status === "pending" && <OrderRefresh />}
      <h1 className="display text-3xl sm:text-4xl" role="status">
        {message.title}
      </h1>
      <p className="text-muted">
        {order.eventTitle}: {order.tierName} × {order.quantity}, {order.amountUah} ₴.
      </p>
      <p>{message.text}</p>
      <div className="flex flex-wrap gap-3">
        {order.status === "paid" && (
          <Link href="/account" className="btn btn-primary">
            Мої квитки
          </Link>
        )}
        {(order.status === "expired" || order.status === "declined") && (
          <Link href={`/events/${order.eventSlug}`} className="btn btn-primary">
            Повернутися до події
          </Link>
        )}
      </div>
    </>
  );
}
