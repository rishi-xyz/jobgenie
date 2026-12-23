import { format, formatDistanceToNow } from "date-fns";
import { Minus, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { IndustryInsight } from "@/generated/prisma/client";
import { cn, humanize } from "@/lib/utils";

type SalaryRange = { role: string; min: number; max: number; median: number; currency?: string };

const OUTLOOK_ICONS: Record<string, LucideIcon> = {
  POSITIVE: TrendingUp,
  NEUTRAL: Minus,
  NEGATIVE: TrendingDown,
};

const DEMAND_STEPS: Record<string, number> = { LOW: 1, MEDIUM: 2, HIGH: 3 };

/** A server component: with the chart drawn in HTML there is nothing to hydrate. */
export default function DashboardView({ insights }: { insights: IndustryInsight }) {
  const OutlookIcon = OUTLOOK_ICONS[insights.marketOutlook] ?? Minus;
  const demand = DEMAND_STEPS[insights.demandLevel] ?? 0;
  const growth = insights.growthRate;

  return (
    <div className="space-y-6">
      <dl className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3">
        <Fact label="Outlook">
          <OutlookIcon className="size-5 text-muted-foreground" aria-hidden="true" />
          {humanize(insights.marketOutlook)}
        </Fact>
        <Fact label="Growth">
          {growth > 0 ? "+" : ""}
          {growth.toFixed(1)}%
        </Fact>
        <Fact label="Demand for people">
          {humanize(insights.demandLevel)}
          {/* Three steps, because the level has three values. It was a bar that
              was always full and only changed colour. */}
          <span className="flex gap-1" aria-hidden="true">
            {[1, 2, 3].map((step) => (
              <span
                key={step}
                className={cn("h-2 w-6 rounded-sm", step <= demand ? "bg-primary" : "bg-muted")}
              />
            ))}
          </span>
        </Fact>
      </dl>

      <SalaryRanges ranges={insights.salaryRanges as unknown as SalaryRange[]} />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>What is changing</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-2.5 pl-5 text-sm leading-relaxed marker:text-muted-foreground">
              {insights.keyTrends.map((trend) => (
                <li key={trend}>{trend}</li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Skills</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <SkillList label="Asked for most" skills={insights.topSkills} variant="secondary" />
            <SkillList label="Worth learning next" skills={insights.recommendedSkills} />
          </CardContent>
        </Card>
      </div>

      <p className="text-sm text-muted-foreground">
        Estimates written by an AI model on {format(new Date(insights.lastUpdated), "d MMMM yyyy")}.
        The next update is due{" "}
        {formatDistanceToNow(new Date(insights.nextUpdate), { addSuffix: true })}.
      </p>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="bg-card p-5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 flex items-center gap-2.5 font-display text-2xl font-bold">{children}</dd>
    </div>
  );
}

function SkillList({
  label,
  skills,
  variant = "outline",
}: {
  label: string;
  skills: string[];
  variant?: "outline" | "secondary";
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">{label}</h3>
      <ul className="flex flex-wrap gap-1.5">
        {skills.map((skill) => (
          <li key={skill}>
            <Badge variant={variant} className="font-normal">
              {skill}
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

function money(value: number, currency: string): string {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Each role as one line from its lowest to its highest pay, on a shared scale.
 *
 * It was three bars per role, all starting at zero, which drew the part nobody
 * asked about and left the range itself to be worked out by eye.
 */
function SalaryRanges({ ranges }: { ranges: SalaryRange[] }) {
  if (!ranges?.length) return null;
  const ceiling = Math.max(...ranges.map((range) => range.max), 1);
  const at = (value: number) => `${(value / ceiling) * 100}%`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Salary by role</CardTitle>
        <CardDescription>
          Yearly, before tax. Each bar runs from the low end to the high end, and the mark is the
          median.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-5 sm:space-y-4">
          {ranges.map((range) => {
            const currency = range.currency ?? "USD";
            const low = money(range.min, currency);
            const high = money(range.max, currency);
            const median = money(range.median, currency);
            return (
              <li
                key={range.role}
                title={`${range.role}: ${low} to ${high}, median ${median}`}
                className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 sm:grid-cols-[11rem_minmax(0,1fr)_13rem]"
              >
                <span className="text-sm font-medium">{range.role}</span>
                <span
                  className="relative h-3 rounded-sm bg-muted max-sm:order-last max-sm:col-span-2"
                  aria-hidden="true"
                >
                  <span
                    className="absolute inset-y-0 rounded-sm bg-primary"
                    style={{ left: at(range.min), width: at(range.max - range.min) }}
                  />
                  <span
                    className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card"
                    style={{ left: at(range.median) }}
                  />
                </span>
                <span className="text-right text-sm text-muted-foreground tabular-nums">
                  <span className="font-medium text-foreground">{median}</span>
                  <span className="sr-only"> median</span>, {low} to {high}
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
