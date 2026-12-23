import { MarketingFaq } from "@/components/marketing/faq";
import { MarketingFeatures } from "@/components/marketing/feature";
import { MarketingFooter } from "@/components/marketing/footer";
import { MarketingHeader } from "@/components/marketing/header";
import { MarketingHero } from "@/components/marketing/hero";
import { MarketingPricing } from "@/components/marketing/pricing";
import { MarketingScoring } from "@/components/marketing/scoring";

export default function Home() {
  return (
    <div className="flex min-h-dvh flex-col">
      <MarketingHeader />
      <main className="flex-grow">
        <MarketingHero />
        <MarketingScoring />
        <MarketingFeatures />
        <MarketingPricing />
        <MarketingFaq />
      </main>
      <MarketingFooter />
    </div>
  );
}
