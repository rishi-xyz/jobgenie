"use client";

import { format } from "date-fns";
import { useMemo } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { QuizAttemptWithAnswers } from "@/types/interview";

const TICK = { fill: "var(--muted-foreground)", fontSize: 12 };

export default function PerformanceChart({
  assessments,
}: {
  assessments: QuizAttemptWithAnswers[];
}) {
  // Oldest first, so time runs left to right: getQuizAttempts() is newest
  // first. The attempt number is the x value because two quizzes can share a
  // day, and a date axis would merge their labels.
  const chartData = useMemo(
    () =>
      [...assessments].reverse().map((assessment, index) => ({
        attempt: index + 1,
        date: format(new Date(assessment.createdAt), "d MMM"),
        score: Math.round(assessment.score),
      })),
    [assessments],
  );

  // One point is not a trend.
  if (chartData.length < 2) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Quiz scores over time</CardTitle>
        <CardDescription>Percent correct in each quiz, oldest first.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="attempt"
                tickFormatter={(attempt: number) => chartData[attempt - 1]?.date ?? ""}
                tick={TICK}
                tickLine={false}
                axisLine={{ stroke: "var(--border)" }}
                minTickGap={24}
              />
              <YAxis
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tick={TICK}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                cursor={{ stroke: "var(--input)" }}
                content={({ active, payload }) =>
                  active && payload?.length ? (
                    <div className="rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
                      <p className="font-medium">{payload[0].value}% correct</p>
                      <p className="text-xs text-muted-foreground">{payload[0].payload.date}</p>
                    </div>
                  ) : null
                }
              />
              <Line
                type="linear"
                dataKey="score"
                stroke="var(--primary)"
                strokeWidth={2}
                dot={{ r: 4, fill: "var(--primary)", stroke: "var(--card)", strokeWidth: 2 }}
                activeDot={{ r: 6, fill: "var(--primary)", stroke: "var(--card)", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
