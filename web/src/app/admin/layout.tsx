import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { absolute: "Адмінка" },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <main className="flex-1">{children}</main>;
}
