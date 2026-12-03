"use client";

import Link from "next/link";
import { useState } from "react";
import { logoutAccountAction } from "@/app/(site)/account/actions";
import { ChangePasswordForm } from "./ChangePasswordForm";

const ACTION = "min-h-11 cursor-pointer text-sm font-semibold underline-offset-4 hover:underline";

/** Quiet text actions under the email; the password form opens right there. */
export function AccountActions({ hasPassword }: { hasPassword: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-6">
        {hasPassword ? (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={ACTION}>
            Змінити пароль
          </button>
        ) : (
          <Link href="/account/forgot" className={`${ACTION} content-center`}>
            Задати пароль
          </Link>
        )}
        <form action={logoutAccountAction}>
          <button type="submit" className={`${ACTION} text-muted`}>
            Вийти
          </button>
        </form>
      </div>
      {open && hasPassword && (
        <div className="max-w-sm">
          <ChangePasswordForm />
        </div>
      )}
    </div>
  );
}
