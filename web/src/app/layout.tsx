import type { Metadata, Viewport } from "next";
import { Roboto_Flex, Unbounded } from "next/font/google";
import { SITE } from "@/lib/site";
import "./globals.css";

const flex = Roboto_Flex({
  variable: "--font-flex",
  subsets: ["latin", "cyrillic"],
  axes: ["wdth"],
});

// Only the logo uses it: a wide, heavy face for the brand name.
const unbounded = Unbounded({
  variable: "--font-logo",
  subsets: ["latin"],
  weight: "800",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name}: вечірки у Львові`, template: `%s | ${SITE.name}` },
  description: "Афіша вечірок, лайнапи та квитки.",
  robots: SITE.indexable ? undefined : { index: false, follow: false },
  openGraph: { siteName: SITE.name, locale: "uk_UA", type: "website" },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="uk" className={`${flex.variable} ${unbounded.variable} antialiased`}>
      <body className="flex min-h-dvh flex-col">
        {children}
      </body>
    </html>
  );
}
