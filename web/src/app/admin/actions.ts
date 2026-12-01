"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { login, logout, saveAdminEvent, SessionExpired } from "@/lib/admin-api";
import { validateEventForm, type EventFormValues } from "@/lib/admin-form";
import {
  clearSessionToken,
  getSessionToken,
  LOGIN_PATH,
  requireSessionToken,
  setSessionToken,
} from "@/lib/admin-session";
import { EVENTS_TAG } from "@/lib/queries";

export type LoginState = { error: string | null };
export type SaveState = { errors: string[] };

const MAX_FIELD = 1024;

export async function loginAction(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = formData.get("email");
  const password = formData.get("password");
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    return { error: "Введіть email і пароль." };
  }
  if (email.length > MAX_FIELD || password.length > MAX_FIELD) {
    return { error: "Неправильний email або пароль." };
  }

  let result;
  try {
    result = await login(email, password);
  } catch (error) {
    console.error("Admin sign-in failed", error);
    return { error: "Сервер недоступний. Спробуйте за хвилину." };
  }
  if (!result.ok) {
    return {
      error:
        result.reason === "locked"
          ? "Забагато невдалих спроб. Спробуйте через 15 хвилин."
          : "Неправильний email або пароль.",
    };
  }
  await setSessionToken(result.token, result.expiresAt);
  redirect("/admin");
}

export async function logoutAction(): Promise<void> {
  const token = await getSessionToken();
  if (token) {
    try {
      await logout(token);
    } catch (error) {
      // The cookie is dropped either way; the session then just expires on its own.
      console.error("Admin sign-out failed", error);
    }
  }
  await clearSessionToken();
  redirect(LOGIN_PATH);
}

/** `id` is null for a new event. The server validates again: the browser form is only a convenience. */
export async function saveEventAction(id: number | null, values: EventFormValues): Promise<SaveState> {
  if (id !== null && !(Number.isSafeInteger(id) && id > 0)) return { errors: ["Невідома подія."] };
  // Session first: an anonymous caller must not reach the validation of arbitrary input.
  const token = await requireSessionToken();
  const checked = validateEventForm(values);
  if (!checked.ok) return { errors: checked.errors };

  let result;
  try {
    result = await saveAdminEvent(token, id, checked.input);
  } catch (error) {
    if (error instanceof SessionExpired) {
      await clearSessionToken();
      redirect(LOGIN_PATH);
    }
    console.error("Saving an event failed", error);
    return { errors: ["Не вдалося зберегти: сервер недоступний. Спробуйте ще раз."] };
  }
  if (!result.ok) return { errors: [result.message] };

  // Public pages read events through this tag; drop it so the change shows at once.
  updateTag(EVENTS_TAG);
  redirect("/admin");
}
