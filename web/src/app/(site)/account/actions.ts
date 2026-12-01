"use server";

import { redirect } from "next/navigation";
import { logout, requestCode, verifyCode } from "@/lib/account-api";
import {
  ACCOUNT_LOGIN_PATH,
  clearAccountToken,
  getAccountToken,
  setAccountToken,
} from "@/lib/account-session";

export type RequestCodeState = { error: string | null; sentTo: string | null };
export type VerifyState = { error: string | null };

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_EMAIL = 254;

function readEmail(formData: FormData): string | null {
  const value = formData.get("email");
  if (typeof value !== "string") return null;
  const email = value.trim();
  return email.length <= MAX_EMAIL && EMAIL_PATTERN.test(email) ? email : null;
}

export async function requestCodeAction(
  _previous: RequestCodeState,
  formData: FormData,
): Promise<RequestCodeState> {
  const email = readEmail(formData);
  if (!email) return { error: "Введіть правильну адресу email.", sentTo: null };

  let result;
  try {
    result = await requestCode(email);
  } catch (error) {
    console.error("Requesting a sign-in code failed", error);
    return { error: "Не вдалося надіслати код. Спробуйте за хвилину.", sentTo: null };
  }
  if (!result.ok) {
    return {
      error:
        result.reason === "limited"
          ? "Забагато запитів коду. Спробуйте за кілька хвилин."
          : "Введіть правильну адресу email.",
      sentTo: null,
    };
  }
  return { error: null, sentTo: email };
}

export async function verifyCodeAction(_previous: VerifyState, formData: FormData): Promise<VerifyState> {
  const email = readEmail(formData);
  const code = formData.get("code");
  if (!email || typeof code !== "string" || !/^\d{6}$/.test(code.trim())) {
    return { error: "Введіть код із шести цифр." };
  }

  let result;
  try {
    result = await verifyCode(email, code.trim());
  } catch (error) {
    console.error("Verifying a sign-in code failed", error);
    return { error: "Сервер недоступний. Спробуйте за хвилину." };
  }
  if (!result.ok) return { error: "Код неправильний або застарів. Запросіть новий." };

  await setAccountToken(result.token, result.expiresAt);
  redirect("/account");
}

export async function logoutAccountAction(): Promise<void> {
  const token = await getAccountToken();
  if (token) {
    try {
      await logout(token);
    } catch (error) {
      // The cookie is dropped either way; the session then just expires on its own.
      console.error("Account sign-out failed", error);
    }
  }
  await clearAccountToken();
  redirect(ACCOUNT_LOGIN_PATH);
}
