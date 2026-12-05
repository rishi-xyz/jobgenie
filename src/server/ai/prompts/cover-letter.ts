import { z } from "zod";

import { INPUT_LIMITS } from "@/server/ai/models";
import { capLength, UNTRUSTED_DATA_INSTRUCTION, wrapUntrusted } from "@/server/ai/guardrails";

/**
 * Cover letter generation.
 *
 * The job description used to be interpolated raw into the prompt. It is the
 * single most attacker-controlled field in the product — anyone can paste one,
 * and from task 5.1 they arrive from four public feeds — so it is now capped
 * and delimited as data.
 *
 * Returning an object rather than a bare string also gives the UI something to
 * work with: a subject line and the highlighted skills, instead of one opaque
 * markdown blob.
 */

export const PROMPT_VERSION = "cover-letter/3";

export const coverLetterSchema = z.object({
  /** Markdown body of the letter. */
  content: z.string().min(200).max(6_000),
  /** Suggested email subject, so the UI has something to offer on send. */
  subject: z.string().min(5).max(150),
  /** Which of the candidate's skills the letter leaned on. */
  highlightedSkills: z.array(z.string().min(1).max(60)).max(8),
  /** One-line note on what the letter could not evidence, for the UI to show. */
  gaps: z.array(z.string().min(1).max(200)).max(5),
});

export type CoverLetterOutput = z.infer<typeof coverLetterSchema>;

export type CoverLetterPromptInput = {
  jobTitle: string;
  companyName: string;
  jobDescription: string;
  profile: {
    industry: string | null;
    yearsExperience: number | null;
    skills: string[];
    bio: string | null;
    headline: string | null;
  };
  /**
   * Passages retrieved from the candidate's own resume, and from the posting
   * when it is one we have indexed (task 4.3). Each arrives labelled `[S1]`,
   * `[S2]` … so the letter can cite what it drew on.
   */
  resumeExcerpts?: string[];
  tone?: "PROFESSIONAL" | "ENTHUSIASTIC" | "CONCISE" | "STORYTELLING";
};

const TONE_GUIDANCE: Record<NonNullable<CoverLetterPromptInput["tone"]>, string> = {
  PROFESSIONAL: "Measured and professional. No exclamation marks.",
  ENTHUSIASTIC: "Warm and energetic, while staying credible.",
  CONCISE: "Tight and direct. Under 250 words.",
  STORYTELLING: "Open with a specific short anecdote, then connect it to the role.",
};

export function buildCoverLetterPrompt(input: CoverLetterPromptInput) {
  const jobDescription = capLength(input.jobDescription, INPUT_LIMITS.jobDescription);
  const bio = capLength(input.profile.bio ?? "", INPUT_LIMITS.bio);

  const candidateFacts = [
    `Industry: ${input.profile.industry ?? "unspecified"}`,
    `Years of experience: ${input.profile.yearsExperience ?? "unspecified"}`,
    `Headline: ${input.profile.headline ?? "unspecified"}`,
    `Skills: ${input.profile.skills.length ? input.profile.skills.join(", ") : "unspecified"}`,
  ].join("\n");

  const sections = [
    `Write a cover letter for the role of "${input.jobTitle}" at "${input.companyName}".`,
    "",
    "## Candidate facts (trusted)",
    candidateFacts,
  ];

  if (bio.text.trim()) {
    sections.push("", "## Candidate bio", wrapUntrusted("candidate-bio", bio.text));
  }

  if (input.resumeExcerpts?.length) {
    const markers = input.resumeExcerpts
      .map((excerpt) => excerpt.match(/^\[(S\d+)\]/)?.[1])
      .filter(Boolean)
      .join(", ");

    sections.push(
      "",
      "## Retrieved excerpts",
      "These are real passages from the candidate's own documents. Draw concrete achievements from them, and invent none that are not present.",
      markers
        ? `When a sentence rests on one of them, cite it inline as its marker (${markers}). Cite only these markers; never invent one.`
        : "",
      wrapUntrusted("candidate-documents", input.resumeExcerpts.join("\n\n---\n\n")),
    );
  }

  sections.push(
    "",
    "## Job description",
    wrapUntrusted("job-description", jobDescription.text),
    jobDescription.truncated ? "(The job description above was truncated.)" : "",
    "",
    "## Requirements",
    `- Tone: ${TONE_GUIDANCE[input.tone ?? "PROFESSIONAL"]}`,
    "- Maximum 400 words in `content`.",
    "- Proper business-letter structure, formatted as markdown.",
    "- Ground every claim in the candidate facts, bio or resume excerpts above.",
    "- Invent nothing. If the role wants something the candidate cannot evidence, list it in `gaps` rather than fabricating it.",
    "- Do not use placeholders such as [Your Name] or [Company Address].",
  );

  return {
    system: [
      "You are an experienced career writer. You write specific, grounded cover letters and you never fabricate experience the candidate does not have.",
      UNTRUSTED_DATA_INSTRUCTION,
    ].join("\n\n"),
    prompt: sections.filter(Boolean).join("\n"),
    schemaName: "CoverLetter",
    schemaDescription: "A tailored cover letter plus the skills it highlighted.",
  };
}
