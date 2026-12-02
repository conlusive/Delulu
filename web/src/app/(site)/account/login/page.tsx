import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountLogin } from "@/components/account/AccountLogin";
import { getEmailVerification } from "@/lib/account-api";

export const metadata: Metadata = {
  title: "Вхід",
  robots: { index: false, follow: false },
};

export default function AccountLoginPage() {
  return (
    <div className="shell flex max-w-md flex-col gap-8 py-16 sm:py-24">
      <h1 className="display text-3xl sm:text-4xl">Вхід</h1>
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо…</p>}>
        <LoginPanel />
      </Suspense>
    </div>
  );
}

async function LoginPanel() {
  const verify = await getEmailVerification();
  return (
    <>
      <p className="text-muted">
        {verify
          ? "Увійдіть паролем або кодом з пошти. Тут зберігатимуться ваші квитки."
          : "Увійдіть за email і паролем. Тут зберігатимуться ваші квитки."}
      </p>
      <AccountLogin codeLogin={verify} />
    </>
  );
}
