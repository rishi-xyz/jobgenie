import { FileText } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** The way in to an interview about the user's own resume. */
export default function ResumeInterviewCard({ ownKey }: { ownKey: boolean }) {
  return (
    <Card>
      <CardHeader>
        <div className="space-y-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <FileText className="size-5" aria-hidden="true" />
              Interview from your resume
            </CardTitle>
            <CardDescription className="mt-1.5">
              Upload your resume and be asked about what is on it. Runs on your own API key
              {ownKey ? "." : ", which you have not added yet."}
            </CardDescription>
          </div>
          <Button asChild>
            <Link href="/interview/resume">Use my resume</Link>
          </Button>
        </div>
      </CardHeader>
    </Card>
  );
}
