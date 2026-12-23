import React, { Suspense } from "react";

import { PageHeader } from "@/components/globals/page-header";
import { PageSkeleton } from "@/components/globals/page-skeleton";

type DashboardLayoutProps = {
  children: React.ReactNode;
};

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Industry insights"
        description="Pay, demand and where your field is heading."
      />
      <Suspense fallback={<PageSkeleton heading={false} />}>{children}</Suspense>
    </div>
  );
}
