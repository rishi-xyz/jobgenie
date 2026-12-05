"use client";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useMemo } from "react";
import { format } from "date-fns";
import type { QuizAttemptWithAnswers } from "@/types/interview";

export default function PerformanceChart({
  assessments,
}: {
  assessments: QuizAttemptWithAnswers[];
}) {
  // Purely derived from props, so it belongs in useMemo rather than
  // useState + useEffect: the effect version rendered once with [] and then
  // again with the data, and React Compiler flags the cascading render.
  const chartData = useMemo(
    () =>
      (assessments ?? []).map((assessment) => ({
        date: format(new Date(assessment.createdAt), "MMM dd"),
        score: assessment.score,
      })),
    [assessments],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="gradient-title text-3xl md:text-4xl">Performance Trend</CardTitle>
        <CardDescription>Your quiz scores over time</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" />
              <YAxis domain={[0, 100]} />
              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload?.length) {
                    return (
                      <div className="rounded-lg border bg-background p-2 shadow-md">
                        <p className="text-sm font-medium">Score: {payload[0].value}%</p>
                        <p className="text-xs text-muted-foreground">{payload[0].payload.date}</p>
                      </div>
                    );
                  }
                  return null;
                }}
              />
              <Line type="monotone" dataKey="score" stroke="hsl(var(--primary))" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
