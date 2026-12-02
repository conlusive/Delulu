import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SetPasswordForm } from "@/components/account/SetPasswordForm";
import { getEmailVerification } from "@/lib/account-api";

export const metadata: Metadata = {
  title: "Новий пароль",
  robots: { index: false, follow: false },
};

export default function AccountForgotPage() {
  return (
    <div className="shell flex max-w-md flex-col gap-8 py-16 sm:py-24">
      <div className="flex flex-col gap-3">
        <h1 className="display text-3xl sm:text-4xl">Новий пароль</h1>
        <p className="text-muted">
          Надішлемо код на пошту, після нього задасте пароль. Усі інші входи в акаунт завершаться.
        </p>
      </div>
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо…</p>}>
        <ResetForm />
      </Suspense>
      <p className="border-t border-line pt-5 text-sm text-muted">
        <Link href="/account/login" className="text-fg underline underline-offset-4">
          Повернутися до входу
        </Link>
      </p>
    </div>
  );
}

async function ResetForm() {
  // Without mail there is no way to prove the address, so the reset page is closed.
  if (!(await getEmailVerification())) redirect("/account/login");
  return <SetPasswordForm mode="reset" />;
}
