import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { logoutAction } from "@/app/admin/actions";
import { Logo } from "@/components/Logo";
import { getOverview, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

const LINK = "flex min-h-11 items-center gap-2 rounded-xl px-3 hover:bg-surface";

export default function PanelLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <header className="border-b border-line">
        <div className="shell flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
          <nav aria-label="Адмінка" className="-ml-3 flex flex-wrap items-center text-sm font-medium">
            <Link href="/admin" className="flex min-h-11 items-center px-3" aria-label="Огляд">
              <Logo />
            </Link>
            <Link href="/admin" className={LINK}>
              Огляд
            </Link>
            <Link href="/admin/events" className={LINK}>
              Події
            </Link>
            <Link href="/admin/orders" className={LINK}>
              Замовлення
              <Suspense>
                <RefundCounter />
              </Suspense>
            </Link>
            <Link href="/admin/venues" className={LINK}>
              Майданчики
            </Link>
            <Link href="/" className={`${LINK} text-muted`}>
              На сайт
            </Link>
          </nav>
          <form action={logoutAction}>
            <button type="submit" className="btn btn-quiet min-h-11 px-4 text-sm">
              Вийти
            </button>
          </form>
        </div>
      </header>
      <div className="shell py-8 sm:py-12">{children}</div>
    </>
  );
}

/** Orders waiting for a manual refund: the one thing that cannot wait for the organizer to look. */
async function RefundCounter() {
  const token = await requireSessionToken();
  let count = 0;
  try {
    count = (await getOverview(token)).refundNeeded;
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    // The counter is a hint: a failed load must not break the menu.
    console.error("Loading the refund counter failed", error);
  }
  if (count === 0) return null;
  return (
    <span
      aria-label={`Потрібних повернень: ${count}`}
      className="min-w-5 rounded-md bg-fg px-1.5 text-center text-xs font-bold leading-5 text-bg"
    >
      {count}
    </span>
  );
}
