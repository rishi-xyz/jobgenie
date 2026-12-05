import React from "react";

import Header from "@/components/globals/header";

/**
 * Better Auth needs no client-side session provider, so the NextAuth
 * <SessionProvider> wrapper is gone. Authorisation is enforced per page and
 * action by requireUser() / requireOnboardedUser(); src/proxy.ts only does the
 * cheap cookie-presence redirect.
 */
const PlatformLayout = ({ children }: { children: React.ReactNode }) => {
  return (
    <>
      <Header />
      <div className="container mx-auto mt-24 mb-20">{children}</div>
    </>
  );
};

export default PlatformLayout;
