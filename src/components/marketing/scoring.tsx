import { InView } from "@/components/marketing/in-view";
import { MatchExample } from "@/components/marketing/match-example";

/** The hero's stripes explained: the example posting, with every point shown. */
export function MarketingScoring() {
  return (
    <section id="score" className="bg-card">
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 md:py-28">
        <div className="rise grid items-end gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-16">
          <h2 className="font-display text-4xl leading-[1.02] font-extrabold tracking-[-0.025em] sm:text-5xl md:text-6xl">
            Six colours, one score, nothing hidden
          </h2>
          <p className="max-w-[34rem] text-lg leading-relaxed text-muted-foreground">
            Your profile, skills, role, seniority, location and pay are each compared with the
            posting. Choose a line to see the words that earned its points.
          </p>
        </div>
        <InView className="mt-12 md:mt-16">
          <MatchExample />
        </InView>
      </div>
    </section>
  );
}
