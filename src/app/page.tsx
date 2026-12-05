import { MarketingHeader } from "@/components/marketing/header";
import { MarketingHero } from "@/components/marketing/hero";
import { MarketingBrands } from "@/components/marketing/brand";
import { MarketingFeatures } from "@/components/marketing/feature";
import { MarketingWorking } from "@/components/marketing/working";
import { MarketingTestimonials } from "@/components/marketing/testimonial";
import { MarketingPricing } from "@/components/marketing/pricing";
import { MarketingCta } from "@/components/marketing/cta";
import { MarketingFooter } from "@/components/marketing/footer";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col">
      <MarketingHeader />
      <main className="flex-grow">
        <MarketingHero />
        <MarketingBrands />
        <MarketingFeatures />
        <MarketingWorking />
        <MarketingTestimonials />
        <MarketingPricing />
        <MarketingCta />
      </main>
      <MarketingFooter />
    </div>
  );
}
