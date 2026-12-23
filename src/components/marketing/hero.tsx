import Link from "next/link";

import { heroExamples } from "@/components/marketing/examples";
import { HeroScene } from "@/components/marketing/hero-scene";
import { type RibbonPoint, SmokeRibbon, StripeRule } from "@/components/marketing/smoke";
import { Button } from "@/components/ui/button";
import { ATTRIBUTIONS } from "@/server/jobs/attribution";

/** MANUAL has no attribution: it marks postings people typed in themselves. */
const BOARDS = Object.values(ATTRIBUTIONS).filter((board) => board !== null);

/** From the spout, once around, and out past the top right of the page. */
const SMOKE: RibbonPoint[] = [
  { x: 311, y: 520, width: 12 },
  { x: 372, y: 482, width: 30 },
  { x: 470, y: 425, width: 66 },
  { x: 545, y: 320, width: 96 },
  { x: 505, y: 185, width: 112 },
  { x: 370, y: 130, width: 118 },
  { x: 245, y: 205, width: 122 },
  { x: 260, y: 345, width: 126 },
  { x: 400, y: 395, width: 130 },
  { x: 560, y: 340, width: 136 },
  { x: 680, y: 210, width: 146 },
  { x: 770, y: 50, width: 158 },
  { x: 880, y: -140, width: 172 },
];

export function MarketingHero() {
  return (
    <section className="relative overflow-clip bg-field text-field-foreground">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 pt-10 pb-24 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center lg:gap-10 lg:pt-8 lg:pb-28">
        <div className="relative z-10">
          <h1 className="font-display text-[clamp(3rem,1.2rem+6.2vw,6.25rem)] leading-[0.94] font-extrabold tracking-[-0.035em]">
            See why a job fits before you apply
          </h1>
          <p className="mt-7 max-w-[34rem] text-lg leading-relaxed text-field-foreground/85 sm:text-xl">
            JobGenie reads postings from four job boards, scores each one against your profile, and
            shows you every point. Then it helps you apply.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/sign-in?mode=sign-up">Create a free account</Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="ghost"
              className="border-2 border-field-foreground hover:bg-field-foreground hover:text-field"
            >
              <a href="#score">See how scoring works</a>
            </Button>
          </div>
          <p className="mt-10 max-w-[34rem] text-sm leading-relaxed text-field-foreground/85">
            Postings come from{" "}
            {BOARDS.map((board, index, all) => (
              <span key={board.name}>
                {index > 0 ? (index === all.length - 1 ? " and " : ", ") : ""}
                <a
                  href={board.url}
                  target="_blank"
                  rel={board.requiresFollowedLink ? "noopener" : "noopener noreferrer"}
                  className="rounded-sm font-semibold text-field-foreground underline decoration-field-foreground/40 underline-offset-4 hover:decoration-current focus-visible:ring-[3px] focus-visible:ring-field-foreground focus-visible:outline-none"
                >
                  {board.name}
                </a>
              </span>
            ))}
            . You always apply on the original listing.
          </p>
        </div>

        <HeroScene
          examples={heroExamples()}
          smoke={<SmokeRibbon id="hero-smoke" points={SMOKE} crossing={7} />}
        />
      </div>
      <StripeRule className="absolute inset-x-0 bottom-0" />
    </section>
  );
}
