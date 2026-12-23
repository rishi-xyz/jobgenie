import type { Metadata } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";
import { NuqsAdapter } from "nuqs/adapters/next/app";

import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/provider/theme-provider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/** Headings only. Its uneven, hand-set shapes are the page's one bit of voice. */
const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "JobGenie: see why a job fits before you apply",
  description:
    "JobGenie scores postings from four job boards against your profile, shows the points behind every score, and helps you tailor, track and rehearse each application.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  /**
   * The CSP nonce from src/proxy.ts (task 2.3). next-themes writes an inline
   * script to set the theme class before first paint, and without the nonce
   * the policy blocks it. Reading a request header also makes every page
   * render per request, which a nonce requires: a page prerendered at build
   * time has no request to take one from.
   */
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    // The font variables sit on <html>, where the theme's font tokens are read.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${bricolage.variable}`}
    >
      <body className="antialiased">
        <ThemeProvider
          nonce={nonce}
          attribute={"class"}
          defaultTheme={"system"}
          enableSystem
          disableTransitionOnChange
        >
          {/* nuqs needs an adapter to know how this app navigates. Without it
              every useQueryStates hook throws at render, so it is mounted once
              here rather than per page. */}
          <NuqsAdapter>{children}</NuqsAdapter>
          {/* Sonner's Toaster was never mounted anywhere, while toast() was
              called in ~20 places including every error path in useFetch. All
              of that reporting was silent. */}
          {/* The mobile offset clears the app's bottom tab bar. */}
          <Toaster richColors closeButton mobileOffset={{ bottom: 88 }} />
        </ThemeProvider>
      </body>
    </html>
  );
}
