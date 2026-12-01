import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getAccount, SessionExpired } from "@/lib/account-api";
import { ACCOUNT_LOGIN_PATH, requireAccountToken } from "@/lib/account-session";
import { logoutAccountAction } from "./actions";

export const metadata: Metadata = {
  title: "Мої квитки",
  robots: { index: false, follow: false },
};

export default function AccountPage() {
  return (
    <div className="shell flex flex-col gap-10 py-16 sm:py-24">
      <h1 className="display text-3xl sm:text-4xl">Мої квитки</h1>
      <Suspense fallback={<p role="status" className="text-muted">Завантажуємо…</p>}>
        <AccountBody />
      </Suspense>
    </div>
  );
}

async function AccountBody() {
  const token = await requireAccountToken();
  let account;
  try {
    account = await getAccount(token);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(ACCOUNT_LOGIN_PATH);
    throw error;
  }

  return (
    <>
      <section className="flex max-w-md flex-col items-start gap-4">
        <p className="text-muted">Квитків поки немає. Після покупки вони з’являться тут.</p>
        <Link href="/events" className="btn btn-primary">
          Подивитися афішу
        </Link>
      </section>
      <section className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-6">
        <p className="text-sm text-muted">Ви увійшли як {account.email}</p>
        <form action={logoutAccountAction}>
          <button type="submit" className="btn btn-quiet min-h-11 px-4 text-sm">
            Вийти
          </button>
        </form>
      </section>
    </>
  );
}
