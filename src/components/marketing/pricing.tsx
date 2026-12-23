import Link from "next/link";

import { LampShape } from "@/components/marketing/lamp";
import { Button } from "@/components/ui/button";

/**
 * What it costs, which is nothing here: there are no plans and no billing in
 * this app. Two ways to pay for the AI, and the limits of each.
 */
export function MarketingPricing() {
  return (
    <section id="cost" className="bg-card">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 md:py-28">
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-16">
          <h2 className="font-display text-4xl leading-[1.02] font-extrabold tracking-[-0.025em] sm:text-5xl md:text-6xl">
            Free, up to a daily allowance
          </h2>
          <p className="max-w-[34rem] text-lg leading-relaxed text-muted-foreground">
            There are no plans and nothing to pay here. Browsing, match scores, the tracker and the
            resume checks never use the allowance. The resume verdict, quizzes and interviews do.
          </p>
        </div>

        <div className="mt-12 grid gap-5 md:mt-16 lg:grid-cols-2">
          <div className="flex flex-col gap-8 rounded-[2rem] bg-field p-6 text-field-foreground sm:flex-row sm:items-center sm:p-10">
            <svg
              viewBox="-4 0 308 196"
              className="w-40 shrink-0 self-start sm:w-44 sm:self-center"
              aria-hidden="true"
            >
              <LampShape />
            </svg>
            <div>
              <h3 className="font-display text-3xl font-bold tracking-tight">
                The shared allowance
              </h3>
              <p className="mt-3 leading-relaxed text-field-foreground/85">
                Every account gets a number of AI tokens a day. The gauge at the top of the app
                shows what is used, and it starts again at 00:00 UTC.
              </p>
              <Button asChild size="lg" className="mt-6">
                <Link href="/sign-in?mode=sign-up">Create a free account</Link>
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-8 rounded-[2rem] bg-tint-blush p-6 sm:flex-row sm:items-center sm:p-10">
            <KeyPicture />
            <div>
              <h3 className="font-display text-3xl font-bold tracking-tight">Your own API key</h3>
              <p className="mt-3 leading-relaxed text-foreground/85">
                Add one from OpenRouter or OpenAI and the daily limit no longer applies to writing.
                You pay that provider directly. The key is encrypted before it is stored and never
                shown again. Spoken audio still uses the shared allowance.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function KeyPicture() {
  return (
    <svg
      viewBox="0 0 200 200"
      className="w-36 shrink-0 self-start sm:w-40 sm:self-center"
      aria-hidden="true"
    >
      <g transform="rotate(-38 100 100)">
        <path
          d="M96 88h96a7 7 0 0 1 7 7v31a6 6 0 0 1-6 6h-10a6 6 0 0 1-6-6v-10h-10v7a6 6 0 0 1-6 6h-8a6 6 0 0 1-6-6v-7H96z"
          fill="var(--raspberry)"
        />
        <path d="M96 88h100v8H96z" fill="var(--blush)" />
        <circle cx="58" cy="102" r="50" fill="var(--raspberry)" />
        <path
          d="M22 86a39 39 0 0 1 30-23"
          fill="none"
          stroke="var(--blush)"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <circle cx="50" cy="102" r="17" fill="var(--tint-blush)" />
      </g>
    </svg>
  );
}
