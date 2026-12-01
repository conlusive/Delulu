"use server";

import { redirect } from "next/navigation";
import { logout, passwordLogin, requestCode, setPassword, verifyCode } from "@/lib/account-api";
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

// The email is echoed back so a failed attempt does not wipe the field (React resets the form).
export type PasswordLoginState = { error: string | null; email: string };
export type SetPasswordState = { error: string | null };

// Mirrors the API (SetPasswordIn): the server stays the judge, this only gives early feedback.
const MIN_PASSWORD = 10;
const MAX_PASSWORD = 128;

// Counted in code points like the API does, not in UTF-16 units (an emoji is one character).
function passwordLength(password: string): number {
  return [...password].length;
}

function readPassword(formData: FormData): string | null {
  const value = formData.get("password");
  // Not trimmed: spaces can be part of a password.
  return typeof value === "string" && value.length > 0 ? value : null;
}

export async function passwordLoginAction(
  _previous: PasswordLoginState,
  formData: FormData,
): Promise<PasswordLoginState> {
  const email = readEmail(formData);
  const typedEmail = email ?? "";
  const password = readPassword(formData);
  if (!email || !password || passwordLength(password) > MAX_PASSWORD) {
    return { error: "Невірний email або пароль.", email: typedEmail };
  }

  let result;
  try {
    result = await passwordLogin(email, password);
  } catch (error) {
    console.error("Password sign-in failed", error);
    return { error: "Сервер недоступний. Спробуйте за хвилину.", email };
  }
  if (!result.ok) {
    return {
      error:
        result.reason === "limited"
          ? "Забагато спроб. Спробуйте за 15 хвилин або увійдіть за кодом з пошти."
          : "Невірний email або пароль.",
      email,
    };
  }

  await setAccountToken(result.token, result.expiresAt);
  redirect("/account");
}

export async function setPasswordAction(
  _previous: SetPasswordState,
  formData: FormData,
): Promise<SetPasswordState> {
  const email = readEmail(formData);
  const code = formData.get("code");
  const password = readPassword(formData);
  if (!email || typeof code !== "string" || !/^\d{6}$/.test(code.trim())) {
    return { error: "Введіть код із шести цифр." };
  }
  if (
    !password ||
    passwordLength(password) < MIN_PASSWORD ||
    passwordLength(password) > MAX_PASSWORD
  ) {
    return { error: `Пароль має містити від ${MIN_PASSWORD} до ${MAX_PASSWORD} символів.` };
  }

  let result;
  try {
    result = await setPassword(email, code.trim(), password);
  } catch (error) {
    console.error("Setting a password failed", error);
    return { error: "Сервер недоступний. Спробуйте за хвилину." };
  }
  if (!result.ok) {
    return {
      error:
        result.reason === "code"
          ? "Код неправильний або застарів. Запросіть новий."
          : "Перевірте email і пароль.",
    };
  }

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
