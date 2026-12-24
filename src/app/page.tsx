import { MarketingBoards } from "@/components/marketing/boards";
import { MarketingFaq } from "@/components/marketing/faq";
import { MarketingFeatures } from "@/components/marketing/feature";
import { MarketingFooter } from "@/components/marketing/footer";
import { MarketingHeader } from "@/components/marketing/header";
import { MarketingHero } from "@/components/marketing/hero";
import { MarketingPricing } from "@/components/marketing/pricing";
import { MarketingScoring } from "@/components/marketing/scoring";
import { MarketingSteps } from "@/components/marketing/steps";
import { isSignedIn } from "@/server/auth/require-user";

export default async function Home() {
  const signedIn = await isSignedIn();

  return (
    <div className="flex min-h-dvh flex-col">
      <MarketingHeader signedIn={signedIn} />
      <main className="flex-grow">
        <MarketingHero signedIn={signedIn} />
        <MarketingBoards />
        <MarketingSteps />
        <MarketingScoring />
        <MarketingFeatures />
        <MarketingPricing signedIn={signedIn} />
        <MarketingFaq />
      </main>
      <MarketingFooter signedIn={signedIn} />
    </div>
  );
}
