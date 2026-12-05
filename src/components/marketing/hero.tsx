import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "../ui/button";
import Image from "next/image";
import Heroimg from "@public/heroimg.png";
import Link from "next/link";

export const MarketingHero = () => {
  return (
    <section className="relative overflow-hidden py-20 md:py-32">
      <div className="absolute inset-0 -z-10 bg-gradient-to-br from-primary/10 to-transparent" />
      <div
        className="absolute -top-24 -right-24 h-96 w-96 animate-pulse rounded-full bg-primary/10 opacity-70 blur-3xl"
        style={{ animationDuration: "8s" }}
      />
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 md:grid-cols-2">
          <div className="max-w-xl duration-700 animate-in slide-in-from-left-10">
            <h1 className="mb-6 bg-gradient-to-br from-brand to-brand-2 bg-clip-text text-4xl font-bold tracking-tight text-transparent md:text-5xl lg:text-6xl">
              Your AI Career Coach for Professional Success
            </h1>
            <p className="mb-8 text-xl text-muted-foreground">
              Personalized career guidance, interview preparation, and industry insights powered by
              advanced AI to help you achieve your career goals.
            </p>
            <div className="flex flex-col gap-4 sm:flex-row">
              <Link href={"/dashboard"}>
                <Button size="lg" className="group cursor-pointer">
                  Get Started Free
                  <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Button>
              </Link>
              <Button size="lg" variant="outline" className="cursor-pointer">
                See How It Works
              </Button>
            </div>
            <div className="mt-8 flex items-center text-sm text-muted-foreground">
              <CheckCircle2 className="mr-2 h-4 w-4 text-primary" />
              No credit card required
              <span className="mx-2">•</span>
              <CheckCircle2 className="mr-2 h-4 w-4 text-primary" />
              14-day free trial
            </div>
          </div>
          <div className="relative duration-700 animate-in slide-in-from-right-10">
            <div className="relative m-10 overflow-hidden rounded-2xl shadow-2xl">
              <Image
                src={Heroimg}
                alt="AI Career Coach Dashboard"
                width={150}
                height={150}
                className="h-auto w-full"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent"></div>
            </div>
            <div
              className="absolute -bottom-6 -left-6 rotate-3 transform animate-bounce rounded-lg bg-gradient-to-r from-brand to-brand-2 p-4 shadow-lg"
              style={{ animationDuration: "3s" }}
            >
              <div className="flex items-center space-x-2">
                <CheckCircle2 className="h-5 w-5 text-green-500" />
                <span className="font-medium text-primary">Interview success rate +75%</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
