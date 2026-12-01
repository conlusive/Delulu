"use client";

import { useActionState } from "react";
import {
  requestCodeAction,
  verifyCodeAction,
  type RequestCodeState,
  type VerifyState,
} from "@/app/(site)/account/actions";

const REQUEST_INITIAL: RequestCodeState = { error: null, sentTo: null };
const VERIFY_INITIAL: VerifyState = { error: null };

export function AccountLogin() {
  const [requested, requestAction, requesting] = useActionState(requestCodeAction, REQUEST_INITIAL);
  const [verified, verifyAction, verifying] = useActionState(verifyCodeAction, VERIFY_INITIAL);

  if (!requested.sentTo) {
    return (
      <form action={requestAction} className="flex flex-col gap-5">
        <label className="flex flex-col gap-2 text-sm font-medium">
          Email
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            className="field"
          />
        </label>
        {requested.error && (
          <p role="alert" className="text-sm font-medium">
            {requested.error}
          </p>
        )}
        <button type="submit" disabled={requesting} className="btn btn-primary self-start disabled:opacity-60">
          {requesting ? "Надсилаємо…" : "Отримати код"}
        </button>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <p>
        Надіслали код на <strong>{requested.sentTo}</strong>. Він діє 10 хвилин.
      </p>
      <form action={verifyAction} className="flex flex-col gap-5">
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
        {verified.error && (
          <p role="alert" className="text-sm font-medium">
            {verified.error}
          </p>
        )}
        <button type="submit" disabled={verifying} className="btn btn-primary self-start disabled:opacity-60">
          {verifying ? "Входимо…" : "Увійти"}
        </button>
      </form>
      <form action={requestAction} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <input type="hidden" name="email" value={requested.sentTo} />
        <button type="submit" disabled={requesting} className="underline underline-offset-4 disabled:opacity-60">
          {requesting ? "Надсилаємо…" : "Надіслати код ще раз"}
        </button>
        <a href="/account/login" className="text-muted underline underline-offset-4">
          Інша адреса
        </a>
      </form>
    </div>
  );
}
