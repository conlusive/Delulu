"use client";

import { useEffect, useRef } from "react";
import type { Checkout } from "@/lib/orders-api";

/** Sends the buyer to the provider's payment page: a POST form, submitted at once, but only the
 * first time, so Back from the bank leaves the button instead of bouncing the buyer there again. */
export function PayRedirect({ checkout }: { checkout: Checkout }) {
  const form = useRef<HTMLFormElement>(null);

  const reference = checkout.fields.find((field) => field.name === "orderReference")?.value ?? "";

  useEffect(() => {
    const key = `pay-sent:${reference}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    form.current?.submit();
  }, [reference]);

  return (
    <form ref={form} method="POST" action={checkout.action} className="flex flex-col items-start gap-4">
      {checkout.fields.map((field, index) => (
        <input key={index} type="hidden" name={field.name} value={field.value} />
      ))}
      <p role="status" className="text-muted">
        Переходимо до оплати…
      </p>
      <button type="submit" className="btn btn-primary">
        Перейти до оплати
      </button>
    </form>
  );
}
