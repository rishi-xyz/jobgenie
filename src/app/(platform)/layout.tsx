import React from "react";

import { AppSidebar } from "@/components/globals/app-sidebar";
import Header from "@/components/globals/header";
import { MobileTabs } from "@/components/globals/mobile-tabs";

/**
 * Better Auth needs no client-side session provider, so the NextAuth
 * <SessionProvider> wrapper is gone. Authorisation is enforced per page and
 * action by requireUser() / requireOnboardedUser(); src/proxy.ts only does the
 * cheap cookie-presence redirect.
 */
const PlatformLayout = ({ children }: { children: React.ReactNode }) => {
  return (
    <div className="flex min-h-dvh">
      <a
        href="#content"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header />
        {/* The one place page width and padding are set. The extra space at the
            bottom keeps the last control clear of the phone tab bar. */}
        <main
          id="content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-28 outline-none sm:px-6 lg:px-8 lg:pt-8 lg:pb-16"
        >
          {children}
        </main>
      </div>
      <MobileTabs />
    </div>
  );
};

export default PlatformLayout;
