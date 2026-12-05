import { ArrowRight } from "lucide-react";
import { Button } from "../ui/button";

export const MarketingCta = () => {
  return (
    <section id="contact" className="relative overflow-hidden py-20 md:py-32">
      <div
        className="absolute -bottom-24 -left-24 h-96 w-96 animate-pulse rounded-full bg-primary/10 opacity-70 blur-3xl"
        style={{ animationDuration: "8s" }}
      />
      <div className="relative z-10 container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl rounded-2xl border border-border bg-card p-8 shadow-xl md:p-12">
          <div className="mb-8 text-center">
            <h2 className="mb-4 text-3xl font-bold md:text-4xl">Ready to Advance Your Career?</h2>
            <p className="text-xl text-muted-foreground">
              Join thousands of professionals who have transformed their careers with JobGenie.
            </p>
          </div>
          <div className="flex flex-col justify-center gap-4 sm:flex-row">
            <Button size="lg" className="group cursor-pointer">
              Start Free Trial
              <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Button>
            <Button size="lg" variant="outline" className="cursor-pointer">
              Schedule a Demo
            </Button>
          </div>
          <div className="mt-8 text-center text-sm text-muted-foreground">
            No credit card required. 14-day free trial. Cancel anytime.
          </div>
        </div>
      </div>
    </section>
  );
};
