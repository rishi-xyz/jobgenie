import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getCoverLetter } from "@/actions/cover-letter";
import CoverLetterPreview from "@/components/cover-letter/cover-letter-preview";
import { requireUser } from "@/server/auth/require-user";

type Props = {
  params: Promise<{ id: string }>;
};

export default async function EditCoverLetterPage({ params }: Props) {
  const { id } = await params;
  // The page's own session check, redirecting. The proxy only sees that a
  // cookie exists, and the action below throws on a stale one, which used
  // to render the error screen instead of sending the visitor to sign-in.
  await requireUser(`/ai-cover-letter/${id}`);
  const coverLetter = await getCoverLetter(id);

  return (
    <div className="container mx-auto py-6">
      <div className="flex flex-col space-y-2">
        <Link href="/ai-cover-letter">
          <Button variant="link" className="gap-2 pl-0">
            <ArrowLeft className="h-4 w-4" />
            Back to Cover Letters
          </Button>
        </Link>

        <h1 className="mb-6 gradient-title text-6xl font-bold">
          {coverLetter?.jobTitle} at {coverLetter?.companyName}
        </h1>
      </div>

      <CoverLetterPreview content={coverLetter?.content || ""} />
    </div>
  );
}
