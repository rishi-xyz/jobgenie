import type { Metadata } from "next";

import { getAiSettings } from "@/actions/ai-settings";
import { ProviderKeys } from "@/components/settings/provider-keys";
import { QuotaMeter } from "@/components/settings/quota-meter";
import { sharedProvidersConfigured } from "@/server/ai/providers";
import { requireUser } from "@/server/auth/require-user";

export const metadata: Metadata = {
  title: "AI & models | JobGenie",
};

// Usage changes with every generation, so this must not be cached.
export const dynamic = "force-dynamic";

export default async function ModelSettingsPage() {
  await requireUser("/settings/models");
  const { keys, quota } = await getAiSettings();
  const shared = sharedProvidersConfigured();

  const noSharedTier = !shared.workersAi && !shared.openRouter;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">AI &amp; models</h2>
        <p className="text-sm text-muted-foreground">
          Where your generations run, and what they cost you.
        </p>
      </div>

      {noSharedTier && keys.length === 0 ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm"
        >
          <p className="font-medium">No AI provider is configured.</p>
          <p className="mt-1 text-muted-foreground">
            This deployment has no shared free tier set up, so generation needs your own API key.
            Add one below.
          </p>
        </div>
      ) : null}

      <QuotaMeter quota={quota} />
      <ProviderKeys keys={keys} />
    </div>
  );
}
