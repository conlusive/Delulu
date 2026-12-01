import type { Metadata } from "next";
import { Onest, Sofia_Sans_Extra_Condensed } from "next/font/google";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SITE } from "@/lib/site";
import "./globals.css";

const condensed = Sofia_Sans_Extra_Condensed({
  variable: "--font-condensed",
  subsets: ["latin", "cyrillic"],
  weight: ["700", "900"],
});

const body = Onest({ variable: "--font-body", subsets: ["latin", "cyrillic"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name}: вечірки у Львові`, template: `%s | ${SITE.name}` },
  description: `${SITE.tagline}. Афіша вечірок, лайнапи та квитки.`,
  robots: SITE.isDemo ? { index: false, follow: false } : undefined,
  openGraph: { siteName: SITE.name, locale: "uk_UA", type: "website" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="uk" className={`${condensed.variable} ${body.variable} antialiased`}>
      <body className="flex min-h-dvh flex-col">
        <Header />
        <main className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
