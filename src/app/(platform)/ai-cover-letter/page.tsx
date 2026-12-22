import { getCoverLetters } from "@/actions/cover-letter";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import CoverLetterList from "@/components/cover-letter/cover-letter-list";
import { requireUser } from "@/server/auth/require-user";

export const dynamic = "force-dynamic";

export default async function CoverLetterPage() {
  // The page's own session check, redirecting. The proxy only sees that a
  // cookie exists, and the action below throws on a stale one, which used
  // to render the error screen instead of sending the visitor to sign-in.
  await requireUser("/ai-cover-letter");
  const coverLetters = await getCoverLetters();

  return (
    <div>
      <div className="mb-5 flex flex-col items-center justify-between gap-2 md:flex-row">
        <h1 className="gradient-title text-6xl font-bold">My Cover Letters</h1>
        <Link href="/ai-cover-letter/new">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Create New Template
          </Button>
        </Link>
      </div>

      <CoverLetterList coverLetters={coverLetters} />
    </div>
  );
}
