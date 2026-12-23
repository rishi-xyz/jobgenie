import { Plus } from "lucide-react";

import { WEIGHTS } from "@/server/jobs/match";

const percent = (weight: number) => `${Math.round(weight * 100)}%`;

const QUESTIONS = [
  {
    question: "How is a match score worked out?",
    // From the scorer's own weights, so this cannot go stale.
    answer: `Six things are compared: how close your profile reads to the posting (${percent(WEIGHTS.SEMANTIC)}), your skills (${percent(WEIGHTS.SKILLS)}), the job title (${percent(WEIGHTS.ROLE)}), seniority (${percent(WEIGHTS.SENIORITY)}), location (${percent(WEIGHTS.LOCATION)}) and pay (${percent(WEIGHTS.SALARY)}). The points you see on a posting add up to its score.`,
  },
  {
    question: "What if a posting leaves something out, like the salary?",
    answer:
      "It is left out of the sum and the rest count for more, so a posting is not marked down for what its board does not publish. A posting we know less about cannot reach the very top of the scale.",
  },
  {
    question: "Does JobGenie apply for me?",
    answer:
      "No. The apply button takes you to the original listing. JobGenie helps you choose, prepare and keep track.",
  },
  {
    question: "What happens to my resume?",
    answer:
      "It is read once and not stored, so you upload it each time. Your email, phone number and links are taken out first, then the text goes to the AI provider that handles the request. Your name stays in it. If you start an interview from it, the questions and your answers are saved with the interview.",
  },
  {
    question: "Do I need a microphone for the interviews?",
    answer:
      "No. Every question is on screen as text, and you can type any answer instead of speaking it.",
  },
];

/**
 * Native details elements: they work before the page's script loads, open from
 * a find-in-page, and need no state. Several can be open at once, so opening
 * one answer never moves the one being read.
 */
export function MarketingFaq() {
  return (
    <section id="questions" className="bg-background">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-20 sm:px-6 md:grid-cols-[1fr_2fr] md:gap-16 md:py-28">
        <h2 className="font-display text-4xl leading-[1.02] font-extrabold tracking-[-0.025em] sm:text-5xl md:text-6xl">
          Questions
        </h2>
        <div className="divide-y border-y">
          {QUESTIONS.map(({ question, answer }) => (
            <details key={question} className="faq group">
              <summary className="flex list-none items-center gap-3 rounded-sm py-5 text-lg font-medium focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                <Plus
                  className="size-5 shrink-0 text-primary transition-transform group-open:rotate-45"
                  aria-hidden="true"
                />
                {question}
              </summary>
              <p className="max-w-prose pb-6 pl-8 leading-relaxed text-muted-foreground">
                {answer}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
