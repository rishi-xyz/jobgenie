import Link from "next/link";

import { Logo } from "@/components/globals/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[70dvh] max-w-xl flex-col items-start justify-center gap-5 px-6 py-16">
      <Logo />
      <h1 className="font-display text-3xl font-bold tracking-tight">This page does not exist</h1>
      <p className="text-muted-foreground">
        The link may be old, or the posting behind it may have closed and been removed.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/jobs">Browse jobs</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/">Go to the home page</Link>
        </Button>
      </div>
    </main>
  );
}
