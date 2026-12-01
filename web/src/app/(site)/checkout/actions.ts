"use server";

import { redirect } from "next/navigation";
import { isEventSlug } from "@/lib/api";
import { createOrder } from "@/lib/orders-api";

export type BuyState = { error: string | null };

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const KEY_PATTERN = /^[\w-]{8,64}$/;
const MAX_QUANTITY = 6;

/** Reserves the tickets and sends the buyer on to the payment. The API checks everything again. */
export async function buyAction(_previous: BuyState, formData: FormData): Promise<BuyState> {
  const eventSlug = formData.get("eventSlug");
  const tierName = formData.get("tierName");
  const email = formData.get("email");
  const requestKey = formData.get("requestKey");
  const quantity = Number(formData.get("quantity"));

  if (typeof eventSlug !== "string" || !isEventSlug(eventSlug)) return { error: "Подію не знайдено." };
  if (typeof tierName !== "string" || !tierName || tierName.length > 80) {
    return { error: "Оберіть тип квитка." };
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    return { error: `Можна взяти від 1 до ${MAX_QUANTITY} квитків.` };
  }
  const address = typeof email === "string" ? email.trim() : "";
  if (address.length > 254 || !EMAIL_PATTERN.test(address)) return { error: "Введіть правильну адресу email." };
  if (typeof requestKey !== "string" || !KEY_PATTERN.test(requestKey)) {
    return { error: "Оновіть сторінку й спробуйте ще раз." };
  }

  let result;
  try {
    result = await createOrder({ eventSlug, tierName, quantity, email: address, requestKey });
  } catch (error) {
    console.error("Creating an order failed", error);
    return { error: "Сервер недоступний. Спробуйте за хвилину: повторна спроба не створить дубль." };
  }
  if (!result.ok) {
    const messages = {
      closed: "Квитків уже немає або продаж закрито. Оновіть сторінку.",
      limited: "У вас уже є кілька неоплачених замовлень. Оплатіть їх або зачекайте 15 хвилин.",
      invalid: "Перевірте email і тип квитка.",
      unavailable: "Онлайн-оплата тимчасово недоступна.",
    } as const;
    return { error: messages[result.reason] };
  }
  redirect(`/checkout/${result.reference}`);
}
