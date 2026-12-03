import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { logoutAction } from "@/app/admin/actions";
import { Logo } from "@/components/Logo";
import { getMe, SessionExpired } from "@/lib/admin-api";
import { LOGIN_PATH, requireSessionToken } from "@/lib/admin-session";

/** The door: a bare page for whoever scans tickets, with nothing of the management panel around it. */
export default function DoorLayout({ children }: { children: ReactNode }) {
  return (
    <div className="admin-theme door min-h-screen">
      <Suspense fallback={<div aria-hidden className="h-14 border-b border-line" />}>
        <DoorBar />
      </Suspense>
      <div className="mx-auto flex max-w-xl flex-col gap-6 px-4 py-6">{children}</div>
    </div>
  );
}

async function DoorBar() {
  const token = await requireSessionToken();
  let role;
  try {
    role = (await getMe(token)).role;
  } catch (error) {
    if (error instanceof SessionExpired) redirect(LOGIN_PATH);
    throw error;
  }
  return (
    <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
      <Link href="/admin/scan" aria-label="Вхід: вибір події" className="flex min-h-10 items-center">
        <Logo />
      </Link>
      <div className="flex items-center gap-4 text-sm text-muted">
        {role === "admin" && (
          <Link href="/admin" className="min-h-10 content-center hover:text-fg">
            Адмінка
          </Link>
        )}
        <form action={logoutAction}>
          <button type="submit" className="min-h-10 hover:text-fg">
            Вийти
          </button>
        </form>
      </div>
    </header>
  );
}
