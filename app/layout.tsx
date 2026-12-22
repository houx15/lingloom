import type { Metadata, Viewport } from "next";
import { Noto_Sans_JP } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { AppShell } from "@/components/AppShell";

const notoJp = Noto_Sans_JP({ variable: "--font-noto-jp", subsets: ["latin"], weight: ["400", "500", "700"], preload: false });

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const metadata: Metadata = {
  title: "Lingloom",
  description: "Interest-driven language learning — Japanese, Spanish, French",
  manifest: `${base}/manifest.webmanifest`,
  // iOS ignores SVG icons for the Home Screen and would fall back to a page screenshot, so a PNG is required.
  icons: { icon: `${base}/icon.svg`, apple: `${base}/icons/apple-touch-icon.png` },
  appleWebApp: { capable: true, title: "Lingloom", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f6f3ef",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <head>
        {/* Legacy signal iOS still reads for "open like an app"; the manifest says the same thing. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
      </head>
      <body className={`${notoJp.variable} antialiased`}>
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
