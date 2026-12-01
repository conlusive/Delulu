import type { Metadata, Viewport } from "next";
import { Roboto_Flex } from "next/font/google";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SITE } from "@/lib/site";
import "./globals.css";

const flex = Roboto_Flex({
  variable: "--font-flex",
  subsets: ["latin", "cyrillic"],
  axes: ["wdth"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name}: вечірки у Львові`, template: `%s | ${SITE.name}` },
  description: `${SITE.tagline}. Афіша вечірок, лайнапи та квитки.`,
  robots: SITE.isDemo ? { index: false, follow: false } : undefined,
  openGraph: { siteName: SITE.name, locale: "uk_UA", type: "website" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="uk" className={`${flex.variable} antialiased`}>
      <body className="flex min-h-dvh flex-col">
        <Header />
        <main className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
