"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./ui";

type Item = { href: string; label: string; icon: IconName; exact?: boolean };

const WORK: Item[] = [
  { href: "/admin", label: "Огляд", icon: "home", exact: true },
  { href: "/admin/events", label: "Події", icon: "calendar" },
  { href: "/admin/orders", label: "Замовлення", icon: "receipt" },
];
const SETTINGS: Item[] = [{ href: "/admin/venues", label: "Майданчики", icon: "pin" }];

/** The side menu (a top strip on a phone). `badge` is the refund counter shown next to Замовлення. */
export function AdminNav({ badge }: { badge: ReactNode }) {
  const path = usePathname();
  const active = (item: Item) => (item.exact ? path === item.href : path.startsWith(item.href));

  const link = (item: Item) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={active(item) ? "page" : undefined}
      className={`flex min-h-10 sm:min-h-9 items-center gap-3 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors ${
        active(item) ? "bg-brand/15 text-brand" : "text-muted hover:bg-fg/5 hover:text-fg"
      }`}
    >
      <Icon name={item.icon} />
      {item.label}
      {item.href === "/admin/orders" && badge}
    </Link>
  );

  return (
    <nav aria-label="Адмінка" className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
      <p className="hidden px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wider text-muted/70 lg:block">
        Робота
      </p>
      {WORK.map(link)}
      <p className="hidden px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-muted/70 lg:block">
        Налаштування
      </p>
      {SETTINGS.map(link)}
    </nav>
  );
}
