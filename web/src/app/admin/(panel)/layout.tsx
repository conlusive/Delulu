import Link from "next/link";
import { logoutAction } from "@/app/admin/actions";
import { SITE } from "@/lib/site";

export default function PanelLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <header className="border-b border-line">
        <div className="shell flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
          <nav aria-label="Адмінка" className="-ml-3 flex items-center text-sm font-medium">
            <Link href="/admin" className="wide flex min-h-11 items-center px-3 text-base font-extrabold">
              {SITE.name}
            </Link>
            <Link href="/admin" className="flex min-h-11 items-center rounded-full px-3 hover:bg-surface">
              Події
            </Link>
            <Link href="/" className="flex min-h-11 items-center rounded-full px-3 text-muted hover:bg-surface">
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
