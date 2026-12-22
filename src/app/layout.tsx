import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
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

export const metadata: Metadata = {
  title: "JobGenie - Your AI Professional Career Coach",
  description:
    "Personalized career guidance, interview preparation, and industry insights powered by advanced AI to help you achieve your career goals",
  icons: "./heroimg.png",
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
    <html lang="en" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <ThemeProvider
          nonce={nonce}
          attribute={"class"}
          defaultTheme={"dark"}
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
          <Toaster richColors closeButton />
        </ThemeProvider>
      </body>
    </html>
  );
}
