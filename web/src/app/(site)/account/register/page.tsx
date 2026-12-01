import type { Metadata } from "next";
import Link from "next/link";
import { SetPasswordForm } from "@/components/account/SetPasswordForm";

export const metadata: Metadata = {
  title: "Створення акаунту",
  robots: { index: false, follow: false },
};

export default function AccountRegisterPage() {
  return (
    <div className="shell flex max-w-md flex-col gap-8 py-16 sm:py-24">
      <div className="flex flex-col gap-3">
        <h1 className="display text-3xl sm:text-4xl">Створення акаунту</h1>
        <p className="text-muted">
          Підтвердимо пошту кодом і збережемо пароль. Тут зберігатимуться ваші квитки.
        </p>
      </div>
      <SetPasswordForm mode="register" />
      <p className="border-t border-line pt-5 text-sm text-muted">
        Вже є акаунт?{" "}
        <Link href="/account/login" className="text-fg underline underline-offset-4">
          Увійти
        </Link>
      </p>
    </div>
  );
}
