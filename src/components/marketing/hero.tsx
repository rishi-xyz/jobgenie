import { heroMatches } from "@/components/marketing/examples";
import { HeroStage } from "@/components/marketing/hero-stage";
import { type RibbonPoint, SmokeRibbon, StripeRule } from "@/components/marketing/smoke";
import { StartButton } from "@/components/marketing/start-button";
import { Button } from "@/components/ui/button";

/** From the spout to behind the window. In the lamp's own 300 by 196 box. */
const FROM_LAMP: RibbonPoint[] = [
  { x: 288, y: 52, width: 11 },
  { x: 335, y: 28, width: 26 },
  { x: 400, y: -20, width: 48 },
  { x: 490, y: -66, width: 72 },
  { x: 620, y: -90, width: 92 },
  { x: 760, y: -100, width: 100 },
];

/** Out from behind the window's top corner, and off the page. */
const PAST_WINDOW: RibbonPoint[] = [
  { x: 60, y: 580, width: 84 },
  { x: 120, y: 450, width: 88 },
  { x: 235, y: 365, width: 92 },
  { x: 345, y: 280, width: 95 },
  { x: 365, y: 160, width: 98 },
  { x: 262, y: 82, width: 101 },
  { x: 155, y: 150, width: 104 },
  { x: 178, y: 272, width: 107 },
  { x: 305, y: 310, width: 112 },
  { x: 450, y: 215, width: 120 },
  { x: 550, y: 50, width: 132 },
  { x: 620, y: -130, width: 146 },
];

export function MarketingHero({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="relative overflow-clip bg-field text-field-foreground">
      <div className="relative mx-auto max-w-7xl px-4 pt-10 pb-20 sm:px-6 lg:pt-12 lg:pb-24">
        <svg
          viewBox="0 0 440 560"
          className="absolute top-0 right-0 hidden w-[20rem] overflow-visible lg:block xl:w-[24rem]"
          aria-hidden="true"
        >
          <SmokeRibbon id="hero-smoke-far" points={PAST_WINDOW} crossing={6} from={1} />
        </svg>

        <h1 className="relative font-display text-[clamp(2.9rem,1.1rem+7.2vw,7rem)] leading-[0.94] font-extrabold tracking-[-0.04em] lg:max-w-[76%]">
          See{" "}
          <span className="relative isolate inline-block">
            why
            <svg
              viewBox="0 0 200 30"
              preserveAspectRatio="none"
              className="absolute top-[88%] -left-[3%] -z-10 h-[0.24em] w-[108%] overflow-visible"
              aria-hidden="true"
            >
              <path
                d="M4 17C48 7 110 4 196 9C140 10 96 15 62 25"
                fill="none"
                stroke="var(--raspberry)"
                strokeWidth="8"
                strokeLinecap="round"
                strokeLinejoin="round"
                pathLength={1}
                className="pen-draw"
              />
            </svg>
          </span>{" "}
          a job fits before you apply
        </h1>

        <div className="mt-9 lg:mt-14">
          <HeroStage
            {...heroMatches()}
            lampSmoke={<SmokeRibbon id="hero-smoke" points={FROM_LAMP} />}
          >
            <p className="text-lg leading-relaxed text-field-foreground/85">
              JobGenie scores postings from four job boards against your profile and shows you every
              point. Then it helps you get ready to apply.
            </p>
            <div className="mt-7 flex flex-wrap gap-3 lg:flex-col lg:items-start">
              <StartButton signedIn={signedIn} />
              <Button
                asChild
                size="lg"
                variant="ghost"
                className="border-2 border-field-foreground hover:bg-field-foreground hover:text-field"
              >
                <a href="#how">See how it works</a>
              </Button>
            </div>
          </HeroStage>
        </div>
      </div>
      <StripeRule className="absolute inset-x-0 bottom-0" />
    </section>
  );
}
