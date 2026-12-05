import type { Metadata } from "next";

import { SettingsNav } from "@/components/settings/settings-nav";

export const metadata: Metadata = {
  title: "Settings | JobGenie",
};

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-4">
      <header className="mb-8">
        <h1 className="gradient-title text-4xl font-bold">Settings</h1>
        <p className="mt-1 text-muted-foreground">
          Manage your profile, sessions and sign-in methods.
        </p>
      </header>

      <div className="grid gap-8 md:grid-cols-[14rem_1fr]">
        <aside className="md:border-r md:pr-4">
          <SettingsNav />
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
