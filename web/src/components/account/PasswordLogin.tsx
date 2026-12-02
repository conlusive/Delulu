"use client";

import Link from "next/link";
import { useActionState } from "react";
import { passwordLoginAction, type PasswordLoginState } from "@/app/(site)/account/actions";

const INITIAL: PasswordLoginState = { error: null, email: "" };

/** `canReset` is off while mail codes are not set up: there is no way to reset a password then. */
export function PasswordLogin({ canReset }: { canReset: boolean }) {
  const [state, action, pending] = useActionState(passwordLoginAction, INITIAL);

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
          autoComplete="current-password"
          required
          maxLength={128}
          className="field"
        />
      </label>
      {state.error && (
        <p role="alert" className="text-sm font-medium">
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="submit" disabled={pending} className="btn btn-primary disabled:opacity-60">
          {pending ? "Входимо…" : "Увійти"}
        </button>
        {canReset && (
          <Link href="/account/forgot" className="text-sm text-muted underline underline-offset-4">
            Забули пароль?
          </Link>
        )}
      </div>
    </form>
  );
}
