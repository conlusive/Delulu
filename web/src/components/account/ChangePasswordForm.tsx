"use client";

import { useActionState } from "react";
import { changePasswordAction, type ChangePasswordState } from "@/app/(site)/account/actions";

const INITIAL: ChangePasswordState = { error: null, done: false };

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changePasswordAction, INITIAL);

  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-2 text-sm font-medium">
        Поточний пароль
        <input name="current" type="password" autoComplete="current-password" required maxLength={128} className="field" />
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">
        Новий пароль
        <input
          name="next"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          className="field"
        />
        <span className="text-xs font-normal text-muted">Від 10 до 128 символів. Інші ваші входи завершаться.</span>
      </label>
      {state.error && (
        <p role="alert" className="text-sm font-medium">
          {state.error}
        </p>
      )}
      {state.done && (
        <p role="status" className="text-sm text-muted">
          Пароль змінено.
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary min-h-11 self-start px-5 text-sm disabled:opacity-60">
        {pending ? "Зберігаємо…" : "Змінити пароль"}
      </button>
    </form>
  );
}
