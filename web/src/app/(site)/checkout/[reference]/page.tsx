import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PayRedirect } from "@/components/PayRedirect";
import { getCheckout, getOrder, isOrderReference } from "@/lib/orders-api";

export const metadata: Metadata = {
  title: "Оплата",
  robots: { index: false, follow: false },
};

export default function CheckoutPage({ params }: PageProps<"/checkout/[reference]">) {
  return (
    <div className="shell flex max-w-md flex-col gap-6 py-16 sm:py-24">
      <h1 className="display text-3xl sm:text-4xl">Оплата</h1>
      <Suspense fallback={<p role="status" className="text-muted">Готуємо оплату…</p>}>
        <CheckoutBody params={params} />
      </Suspense>
    </div>
  );
}

async function CheckoutBody({ params }: Pick<PageProps<"/checkout/[reference]">, "params">) {
  const { reference } = await params;
  if (!isOrderReference(reference)) notFound();
  const [order, checkout] = await Promise.all([getOrder(reference), getCheckout(reference)]);
  if (order === null || checkout === null) notFound();
  // Already paid, expired or declined: the status page explains it.
  if (checkout === "closed") redirect(`/checkout/${reference}/done`);

  return (
    <>
      <p>
        {order.eventTitle}: {order.tierName} × {order.quantity}, разом <strong>{order.amountUah} ₴</strong>.
      </p>
      <PayRedirect checkout={checkout} />
      <Link href={`/events/${order.eventSlug}`} className="text-sm text-muted underline underline-offset-4">
        Повернутися до події
      </Link>
    </>
  );
}
