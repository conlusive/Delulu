import type { Metadata } from "next";
import { AccountLogin } from "@/components/account/AccountLogin";

export const metadata: Metadata = {
  title: "Вхід",
  robots: { index: false, follow: false },
};

export default function AccountLoginPage() {
  return (
    <div className="shell flex max-w-md flex-col gap-8 py-16 sm:py-24">
      <div className="flex flex-col gap-3">
        <h1 className="display text-3xl sm:text-4xl">Вхід</h1>
        <p className="text-muted">
          Увійдіть паролем або кодом з пошти. Тут зберігатимуться ваші квитки.
        </p>
      </div>
      <AccountLogin />
    </div>
  );
}
