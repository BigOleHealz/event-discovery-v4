import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SITE_TITLE } from "@/components/event-format";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const DESCRIPTION = "Find concerts, shows, markets and more around Philadelphia, on a map.";

export const metadata: Metadata = {
  title: SITE_TITLE,
  description: DESCRIPTION,
  // What a shared link shows in a message. Event pages set their own.
  openGraph: { title: SITE_TITLE, description: DESCRIPTION, siteName: SITE_TITLE, type: "website" },
};

// `cover` lets the map reach the screen edges; `env(safe-area-inset-*)` keeps controls clear of them.
export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
