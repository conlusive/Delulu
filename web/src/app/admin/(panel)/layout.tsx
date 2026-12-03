import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { logoutAction } from "@/app/admin/actions";
import { AdminNav } from "@/components/admin/AdminNav";
import { Icon } from "@/components/admin/ui";
import { Logo } from "@/components/Logo";
import { getMe, getOverview, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

export default function PanelLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense fallback={<div className="admin-theme min-h-screen" />}>
      <PanelShell>{children}</PanelShell>
    </Suspense>
  );
}

/** The management panel. A scanner account is sent to the door before any of it is rendered. */
async function PanelShell({ children }: { children: ReactNode }) {
  const token = await requireSessionToken();
  let role;
  try {
    role = (await getMe(token)).role;
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  if (role !== "admin") redirect("/admin/scan");
  return (
    <div className="admin-theme min-h-screen lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="flex flex-col gap-3 border-b border-line px-4 py-3 lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r lg:px-4 lg:py-5">
        <div className="flex items-center justify-between gap-3">
          <Link href="/admin" aria-label="Огляд" className="flex min-h-10 sm:min-h-9 items-center px-3">
            <Logo />
          </Link>
          <span className="hidden text-xs font-semibold uppercase tracking-wider text-muted/70 sm:inline lg:hidden">
            Адмінка
          </span>
        </div>
        {/* usePathname() in the menu is runtime data, so the menu streams in behind a boundary. */}
        <Suspense fallback={<div aria-hidden className="h-11" />}>
          <AdminNav
            badge={
              <Suspense>
                <RefundCounter />
              </Suspense>
            }
          />
        </Suspense>
        <div className="hidden flex-col gap-1 border-t border-line pt-3 lg:mt-auto lg:flex">
          <Link href="/" className="flex min-h-10 sm:min-h-9 items-center gap-3 rounded-lg px-3 text-sm text-muted hover:bg-fg/5 hover:text-fg">
            <Icon name="external" />
            На сайт
          </Link>
          <form action={logoutAction}>
            <button
              type="submit"
              className="flex min-h-10 sm:min-h-9 w-full items-center gap-3 rounded-lg px-3 text-sm text-muted hover:bg-fg/5 hover:text-fg"
            >
              <Icon name="logout" />
              Вийти
            </button>
          </form>
        </div>
      </aside>
      <div className="min-w-0 px-4 py-6 sm:px-8 sm:py-10 lg:px-10">
        <div className="mx-auto flex max-w-6xl flex-col gap-8">{children}</div>
        <div className="mx-auto mt-10 flex max-w-6xl justify-between gap-3 border-t border-line pt-4 text-sm text-muted lg:hidden">
          <Link href="/" className="min-h-10 sm:min-h-9 content-center hover:text-fg">
            На сайт
          </Link>
          <form action={logoutAction}>
            <button type="submit" className="min-h-10 sm:min-h-9 hover:text-fg">
              Вийти
            </button>
          </form>
        </div>
      </div>
    </div>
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
      className="ml-auto min-w-5 rounded-md bg-bad px-1.5 text-center text-xs font-bold leading-5 text-white"
    >
      {count}
    </span>
  );
}
