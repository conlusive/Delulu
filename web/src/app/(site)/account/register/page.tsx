import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { RegisterForm } from "@/components/account/RegisterForm";
import { SetPasswordForm } from "@/components/account/SetPasswordForm";
import { getEmailVerification } from "@/lib/account-api";

export const metadata: Metadata = {
  title: "Створення акаунту",
  robots: { index: false, follow: false },
};

export default function AccountRegisterPage() {
  return (
    <div className="shell flex max-w-md flex-col gap-8 py-16 sm:py-24">
      <h1 className="display text-3xl sm:text-4xl">Створення акаунту</h1>
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо…</p>}>
        <RegisterPanel />
      </Suspense>
      <p className="border-t border-line pt-5 text-sm text-muted">
        Вже є акаунт?{" "}
        <Link href="/account/login" className="text-fg underline underline-offset-4">
          Увійти
        </Link>
      </p>
    </div>
  );
}

async function RegisterPanel() {
  const verify = await getEmailVerification();
  return (
    <>
      <p className="text-muted">
        {verify
          ? "Підтвердимо пошту кодом і збережемо пароль. Тут зберігатимуться ваші квитки."
          : "Введіть email і пароль. Тут зберігатимуться ваші квитки."}
      </p>
      {verify ? <SetPasswordForm mode="register" /> : <RegisterForm />}
    </>
  );
}
