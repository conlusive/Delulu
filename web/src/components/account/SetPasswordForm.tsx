"use client";

import { useActionState } from "react";
import {
  requestCodeAction,
  setPasswordAction,
  type RequestCodeState,
  type SetPasswordState,
} from "@/app/(site)/account/actions";

const REQUEST_INITIAL: RequestCodeState = { error: null, sentTo: null };
const SET_INITIAL: SetPasswordState = { error: null };

type Props = {
  /** Registration and reset share one API call: the emailed code proves the address. */
  mode: "register" | "reset";
};

const COPY = {
  register: { codeButton: "Надіслати код", submit: "Створити акаунт", busy: "Створюємо…" },
  reset: { codeButton: "Надіслати код", submit: "Зберегти пароль", busy: "Зберігаємо…" },
} as const;

export function SetPasswordForm({ mode }: Props) {
  const [requested, requestAction, requesting] = useActionState(requestCodeAction, REQUEST_INITIAL);
  const [saved, saveAction, saving] = useActionState(setPasswordAction, SET_INITIAL);
  const copy = COPY[mode];

  if (!requested.sentTo) {
    return (
      <form action={requestAction} className="flex flex-col gap-5">
        <label className="flex flex-col gap-2 text-sm font-medium">
          Email
          <input name="email" type="email" autoComplete="email" required maxLength={254} className="field" />
        </label>
        {requested.error && (
          <p role="alert" className="text-sm font-medium">
            {requested.error}
          </p>
        )}
        <button type="submit" disabled={requesting} className="btn btn-primary self-start disabled:opacity-60">
          {requesting ? "Надсилаємо…" : copy.codeButton}
        </button>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <p>
        Надіслали код на <strong>{requested.sentTo}</strong>. Він діє 10 хвилин.
      </p>
      <form action={saveAction} className="flex flex-col gap-5">
        <input type="hidden" name="email" value={requested.sentTo} />
        <label className="flex flex-col gap-2 text-sm font-medium">
          Код із листа
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            autoFocus
            className="field wide text-2xl tracking-[0.3em]"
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
        {saved.error && (
          <p role="alert" className="text-sm font-medium">
            {saved.error}
          </p>
        )}
        <button type="submit" disabled={saving} className="btn btn-primary self-start disabled:opacity-60">
          {saving ? copy.busy : copy.submit}
        </button>
      </form>
      <form action={requestAction} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <input type="hidden" name="email" value={requested.sentTo} />
        <button type="submit" disabled={requesting} className="underline underline-offset-4 disabled:opacity-60">
          {requesting ? "Надсилаємо…" : "Надіслати код ще раз"}
        </button>
        <a href={mode === "register" ? "/account/register" : "/account/forgot"} className="text-muted underline underline-offset-4">
          Інша адреса
        </a>
      </form>
    </div>
  );
}
