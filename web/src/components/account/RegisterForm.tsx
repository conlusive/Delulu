"use client";

import { useActionState } from "react";
import { registerAction, type RegisterState } from "@/app/(site)/account/actions";

const INITIAL: RegisterState = { error: null, email: "" };

/** Registration by email and password alone, used while mail codes are not set up. */
export function RegisterForm() {
  const [state, action, pending] = useActionState(registerAction, INITIAL);

  return (
    <form action={action} className="flex flex-col gap-5">
      <label className="flex flex-col gap-2 text-sm font-medium">
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          defaultValue={state.email}
          className="field"
        />
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">
        Пароль
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={128}
          aria-describedby="password-hint"
          className="field"
        />
        <span id="password-hint" className="text-sm font-normal text-muted">
          Від 10 до 128 символів.
        </span>
      </label>
      {state.error && (
        <p role="alert" className="text-sm font-medium">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary self-start disabled:opacity-60">
        {pending ? "Створюємо…" : "Створити акаунт"}
      </button>
    </form>
  );
}
