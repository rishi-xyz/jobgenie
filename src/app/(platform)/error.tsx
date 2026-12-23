"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";

/**
 * Anything a signed-in page throws. The shell stays up around it, so the way
 * out is still on screen. In production the message is only a digest, which is
 * shown because it is what matches the server's log line.
 */
export default function PlatformError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : null;

  return (
    <div className="flex flex-col items-start gap-4 py-12">
      <h1 className="font-display text-2xl font-bold tracking-tight">This page could not load</h1>
      <p className="max-w-prose text-muted-foreground">
        Something failed while building it. Your saved work is not affected. Try again, or pick
        another section.
      </p>
      <Button onClick={() => retry()}>Try again</Button>
      {digest ? <p className="text-xs text-muted-foreground">Error reference: {digest}</p> : null}
    </div>
  );
}
