import type { Metadata } from "next";

import { PageHeader } from "@/components/globals/page-header";
import { SettingsNav } from "@/components/settings/settings-nav";

export const metadata: Metadata = {
  title: "Settings | JobGenie",
};

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-6 lg:space-y-8">
      <PageHeader title="Settings" />
      <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
        <aside>
          <SettingsNav />
        </aside>
        <div className="max-w-2xl min-w-0">{children}</div>
      </div>
    </div>
  );
}
