import Link from "next/link";

import { Logo } from "@/components/globals/logo";
import { LampShape } from "@/components/marketing/lamp";
import { type RibbonPoint, SmokeRibbon } from "@/components/marketing/smoke";
import { StartButton } from "@/components/marketing/start-button";

const SMOKE: RibbonPoint[] = [
  { x: 266, y: 330, width: 12 },
  { x: 330, y: 290, width: 32 },
  { x: 420, y: 250, width: 62 },
  { x: 530, y: 270, width: 84 },
  { x: 640, y: 310, width: 96 },
  { x: 750, y: 240, width: 106 },
  { x: 800, y: 100, width: 116 },
  { x: 880, y: -60, width: 128 },
  { x: 960, y: -180, width: 136 },
];

/** The field here is the lamp's own colour, so the lamp is gold in both themes. */
const GOLD_LAMP = {
  "--lamp": "oklch(0.85 0.165 86)",
  "--lamp-shade": "oklch(0.72 0.16 66)",
  "--lamp-light": "oklch(0.95 0.08 95)",
  "--lamp-trim": "oklch(0.61 0.225 8)",
} as React.CSSProperties;

const LINKS = [
  { href: "#how", label: "How it works" },
  { href: "#score", label: "Scoring" },
  { href: "#what-it-does", label: "What it does" },
  { href: "#cost", label: "What it costs" },
  { href: "#questions", label: "Questions" },
] as const;

/** The last call to act, and only links that go somewhere. */
export function MarketingFooter({ signedIn }: { signedIn: boolean }) {
  return (
    <footer>
      <div className="smoke-scroll relative overflow-clip bg-deep text-deep-foreground">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 pt-20 sm:px-6 lg:grid-cols-2 lg:items-center lg:gap-0 lg:pt-0">
          <div className="relative z-10 lg:py-28">
            <p className="font-display text-4xl leading-[1.02] font-extrabold tracking-[-0.025em] text-balance sm:text-5xl md:text-6xl">
              See what today&apos;s postings score for you
            </p>
            <StartButton
              signedIn={signedIn}
              className="mt-8 bg-marker text-marker-foreground hover:bg-marker/90"
            />
          </div>
          <svg
            viewBox="0 0 640 480"
            className="w-full self-end overflow-visible"
            aria-hidden="true"
            style={GOLD_LAMP}
          >
            <SmokeRibbon id="footer-smoke" points={SMOKE} edge="var(--deep)" />
            <LampShape transform="translate(-20 280)" />
          </svg>
        </div>
      </div>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-8 sm:px-6">
        <Logo />
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
            {LINKS.map(({ href, label }) => (
              <li key={href}>
                <a href={href} className="hover:text-foreground">
                  {label}
                </a>
              </li>
            ))}
            <li>
              <Link href="/dashboard" className="hover:text-foreground">
                {signedIn ? "Dashboard" : "Log in"}
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
