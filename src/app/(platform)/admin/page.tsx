import type { Metadata } from "next";

import {
  AiSection,
  IndexSection,
  IngestionSection,
  SummarySection,
} from "@/components/admin/overview-sections";
import { getAdminOverview } from "@/server/admin/overview";
import { requireAdmin } from "@/server/auth/require-user";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin · JobGenie",
  robots: { index: false, follow: false },
};

/**
 * /admin (task 7.2) — the background work, from the inside.
 *
 * /api/health answers "is it up?" for machines; this answers "what went wrong,
 * and when?" for a person: per-feed run history with error text, AI failures
 * by feature, and how much of the retrieval index is missing its embeddings.
 * Admins only; everyone else gets a 404.
 */
export default async function AdminPage() {
  await requireAdmin("/admin");
  const now = new Date();
  const overview = await getAdminOverview(now);

  return (
    <div className="container mx-auto space-y-8 py-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
        <p className="text-sm text-muted-foreground">
          As of{" "}
          <time dateTime={now.toISOString()}>
            {now.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
          </time>
          . Reload for fresh numbers.
        </p>
      </div>

      <SummarySection overview={overview} />
      <IngestionSection ingestion={overview.ingestion} now={now} />
      <AiSection ai={overview.ai} now={now} />
      <IndexSection index={overview.index} />
    </div>
  );
}
