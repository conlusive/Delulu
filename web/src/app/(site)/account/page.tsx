import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ChangePasswordForm } from "@/components/account/ChangePasswordForm";
import { inactiveReason, TicketCard } from "@/components/account/TicketCard";
import { getAccount, getTickets, SessionExpired, type MyTicket } from "@/lib/account-api";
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
  let tickets: MyTicket[];
  try {
    [account, tickets] = await Promise.all([getAccount(token), getTickets(token)]);
  } catch (error) {
    if (error instanceof SessionExpired) redirect(ACCOUNT_LOGIN_PATH);
    throw error;
  }

  // The API already orders each group by event date.
  const current = tickets.filter((ticket) => !inactiveReason(ticket));
  const archive = tickets.filter((ticket) => inactiveReason(ticket));

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <div className="flex min-w-0 flex-col gap-10">
        <section aria-labelledby="upcoming" className="flex flex-col gap-4">
          <h2 id="upcoming" className="text-xl font-semibold">
            Найближчі {current.length > 0 && <span className="text-muted">· {current.length}</span>}
          </h2>
          {current.length === 0 ? (
            <div className="flex max-w-md flex-col items-start gap-4 rounded-2xl border border-line p-6">
              <p className="text-muted">
                Дійсних квитків поки немає. Купіть квиток на сторінці події, і він з’явиться тут.
              </p>
              <Link href="/events" className="btn btn-primary">
                Подивитися афішу
              </Link>
            </div>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {current.map((ticket) => (
                <TicketCard key={ticket.code} ticket={ticket} />
              ))}
            </ul>
          )}
        </section>

        {archive.length > 0 && (
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-xl font-semibold [&::-webkit-details-marker]:hidden">
              Минулі та скасовані <span className="text-muted">· {archive.length}</span>
              <span aria-hidden className="text-2xl font-normal leading-none group-open:rotate-45">
                +
              </span>
            </summary>
            <ul className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {archive.map((ticket) => (
                <TicketCard key={ticket.code} ticket={ticket} />
              ))}
            </ul>
          </details>
        )}
      </div>

      <aside aria-label="Акаунт" className="flex flex-col gap-5 rounded-2xl border border-line p-5 lg:sticky lg:top-24">
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="grid size-12 shrink-0 place-items-center rounded-xl bg-fg text-lg font-bold text-bg"
          >
            {account.email.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="text-sm text-muted">Ви увійшли як</p>
            <p className="break-all font-semibold">{account.email}</p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 border-t border-line pt-4 text-sm">
          <div>
            <dt className="text-muted">Дійсних квитків</dt>
            <dd className="text-xl font-bold tabular-nums">{current.length}</dd>
          </div>
          <div>
            <dt className="text-muted">Усього куплено</dt>
            <dd className="text-xl font-bold tabular-nums">{tickets.length}</dd>
          </div>
        </dl>
        <details className="group border-t border-line pt-4">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-semibold [&::-webkit-details-marker]:hidden">
            Змінити пароль
            <span aria-hidden className="text-xl font-normal leading-none group-open:rotate-45">
              +
            </span>
          </summary>
          <div className="pt-3">
            <ChangePasswordForm />
          </div>
        </details>
        <div className="flex flex-col gap-2 border-t border-line pt-4 text-sm">
          <Link href="/legal/refund" className="min-h-9 content-center text-muted underline underline-offset-4 hover:text-fg">
            Умови повернення
          </Link>
          <form action={logoutAccountAction}>
            <button type="submit" className="btn btn-quiet min-h-11 w-full px-4 text-sm">
              Вийти
            </button>
          </form>
        </div>
      </aside>
    </div>
  );
}
