import React, { Suspense } from "react";

import { PageSkeleton } from "@/components/globals/page-skeleton";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PageSkeleton />}>{children}</Suspense>;
}
