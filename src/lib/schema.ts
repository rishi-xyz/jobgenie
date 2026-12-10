import { z } from "zod";

import { Seniority, WorkMode } from "@/generated/prisma/enums";

/**
 * Enum values for the form schemas, derived from the generated Prisma enums so
 * a schema change cannot silently drift from the form. `src/generated/prisma/
 * enums.ts` is plain `as const` objects with no runtime dependency on the
 * query engine, so it is safe in a client bundle.
 */
export const SENIORITY_VALUES = Object.values(Seniority) as [Seniority, ...Seniority[]];
export const WORK_MODE_VALUES = Object.values(WorkMode) as [WorkMode, ...WorkMode[]];

/**
 * Zod 4 notes:
 *  - `required_error` / `invalid_type_error` were replaced by a single `error`
 *    parameter, which accepts a string or a function.
 *  - `z.string().email()` is deprecated in favour of the top-level `z.email()`.
 *  - A field with `.default()` or `.transform()` has a different input type
 *    than output type. Forms must therefore be typed with both
 *    `z.input<typeof schema>` and `z.output<typeof schema>` — see the
 *    three-generic `useForm<Input, Context, Output>` calls at the call sites.
 */

export const onboardingSchema = z.object({
  industry: z.string({ error: "Please select an industry" }).min(1, "Please select an industry"),
  // `.min(1)` matters: the form calls setValue("subIndustry", "") when the
  // industry changes, and a bare z.string() accepts that empty string. It then
  // produces a trailing-dash industry key such as "tech-".
  subIndustry: z
    .string({ error: "Please select a specialization" })
    .min(1, "Please select a specialization"),
  bio: z.string().max(500).optional(),
  experience: z
    .string()
    .transform((val) => parseInt(val, 10))
    .pipe(
      z
        .number()
        .min(0, "Experience must be at least 0 years")
        .max(50, "Experience cannot exceed 50 years"),
    ),
  skills: z.string().transform((val) =>
    val
      ? val
          .split(",")
          .map((skill) => skill.trim())
          .filter(Boolean)
      : undefined,
  ),
});

/**
 * The settings form, which is a superset of onboarding.
 *
 * Onboarding collects the four fields the dashboard needs to say anything at
 * all; this covers every editable Profile column. Until now there was no way
 * to change any of them after onboarding — the only writer was the onboarding
 * form, which redirected away the moment a profile existed.
 *
 * Optional text fields coerce "" to undefined rather than writing empty
 * strings into nullable columns, so "cleared" and "never set" stay the same
 * state in the database.
 */
const optionalText = (max: number) =>
  z
    .string()
    .max(max, `Must be ${max} characters or fewer`)
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined));

/** "a, b,, c" -> ["a", "b", "c"]. Also dedupes, since the input is free text. */
const commaList = z
  .string()
  .optional()
  .transform((v) =>
    v
      ? Array.from(
          new Set(
            v
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        )
      : [],
  );

export const profileSettingsSchema = z.object({
  industry: z.string().min(1, "Please select an industry"),
  subIndustry: z.string().min(1, "Please select a specialization"),

  headline: optionalText(120),
  bio: optionalText(500),
  location: optionalText(120),

  experience: z
    .string()
    .min(1, "Please enter your years of experience")
    .transform((val) => parseInt(val, 10))
    .pipe(
      z
        .number({ error: "Years of experience must be a number" })
        .int("Must be a whole number")
        .min(0, "Experience must be at least 0 years")
        .max(50, "Experience cannot exceed 50 years"),
    ),

  // "" is the Select's cleared state and means "not specified", which is a
  // legitimate value for both of these nullable columns.
  seniority: z.enum(SENIORITY_VALUES).or(z.literal("")).optional(),
  workMode: z.enum(WORK_MODE_VALUES).or(z.literal("")).optional(),

  skills: commaList,
  targetRoles: commaList,

  /**
   * Annual gross, in whole currency units; stored as minor units server-side.
   *
   * Validated inside the transform rather than with `.pipe(z.coerce.number())`,
   * because a coerced number's input type is `unknown`, which does not satisfy
   * the `string | undefined` that the preceding transform emits. Accepts
   * grouped input ("2,500,000") since people type salaries that way.
   */
  salaryExpectation: z
    .string()
    .optional()
    .transform((value, ctx) => {
      const raw = value?.replace(/[\s,_]/g, "").trim();
      if (!raw) return undefined;

      if (!/^\d+$/.test(raw)) {
        ctx.addIssue({ code: "custom", message: "Salary must be a whole number" });
        return z.NEVER;
      }

      const parsed = Number(raw);
      if (parsed > 100_000_000) {
        ctx.addIssue({ code: "custom", message: "That salary looks like a typo" });
        return z.NEVER;
      }
      return parsed;
    }),

  salaryCurrency: z
    .string()
    .optional()
    .transform((value, ctx) => {
      const raw = value?.trim().toUpperCase();
      if (!raw) return undefined;

      if (!/^[A-Z]{3}$/.test(raw)) {
        ctx.addIssue({ code: "custom", message: "Use a 3-letter currency code, e.g. USD" });
        return z.NEVER;
      }
      return raw;
    }),
});

export type ProfileSettingsInput = z.input<typeof profileSettingsSchema>;
export type ProfileSettingsOutput = z.output<typeof profileSettingsSchema>;

export const contactSchema = z.object({
  email: z.email("Invalid email address"),
  mobile: z.string().optional(),
  linkedin: z.string().optional(),
  twitter: z.string().optional(),
});

export const entrySchema = z
  .object({
    title: z.string().min(1, "Title is required"),
    organization: z.string().min(1, "Organization is required"),
    startDate: z.string().min(1, "Start date is required"),
    endDate: z.string().optional(),
    description: z.string().min(1, "Description is required"),
    current: z.boolean().default(false),
  })
  .refine((data) => data.current || Boolean(data.endDate), {
    message: "End date is required unless this is your current position",
    path: ["endDate"],
  });

export const resumeSchema = z.object({
  contactInfo: contactSchema,
  summary: z.string().min(1, "Professional summary is required"),
  skills: z.string().min(1, "Skills are required"),
  experience: z.array(entrySchema),
  education: z.array(entrySchema),
  projects: z.array(entrySchema),
});

export const coverLetterSchema = z.object({
  companyName: z.string().min(1, "Company name is required"),
  jobTitle: z.string().min(1, "Job title is required"),
  jobDescription: z.string().min(1, "Job description is required"),
  /**
   * Set when the letter is being written for a posting from the board rather
   * than for pasted text. It is what lets generation ground itself in the
   * posting's own requirement passages and cite them (task 4.3), so it travels
   * with the form rather than being re-derived from the company name.
   */
  jobId: z.string().optional(),
});

/**
 * Setting up a spoken interview.
 *
 * `role` is the one field here that reaches a prompt, so it is bounded on both
 * ends: long enough for "Senior Platform Engineer, payments", short enough
 * that it cannot be used to smuggle a paragraph of instructions into the
 * interviewer's persona. The guardrail wraps untrusted text as data, but a
 * field that is only ever a job title has no business being 4,000 characters
 * either way.
 */
export const interviewSetupSchema = z.object({
  role: z
    .string({ error: "What role are you interviewing for?" })
    .trim()
    .min(2, "What role are you interviewing for?")
    .max(120, "Keep the role under 120 characters"),
  category: z.enum(["TECHNICAL", "BEHAVIOURAL", "SYSTEM_DESIGN", "ROLE_SPECIFIC"]),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]),
  /** A posting from the board, which is what grounds the questions. */
  jobId: z.string().nullish(),
  /**
   * Bounded at 8 because every question is a model call on an allowance
   * counted in thousands of tokens a day, and at 2 because one question is
   * not an interview.
   *
   * Deliberately not `z.coerce.number()`: coercion gives the field an input
   * type of `unknown`, which splits the form's input and output types for a
   * value whose only source is a select that already hands over a number.
   */
  plannedTurns: z.number().int().min(2).max(8).optional(),
});

export type OnboardingInput = z.input<typeof onboardingSchema>;
export type OnboardingOutput = z.output<typeof onboardingSchema>;
export type EntryInput = z.input<typeof entrySchema>;
export type EntryOutput = z.output<typeof entrySchema>;
export type ResumeInput = z.input<typeof resumeSchema>;
export type ResumeOutput = z.output<typeof resumeSchema>;
export type CoverLetterInput = z.input<typeof coverLetterSchema>;
export type InterviewSetupInput = z.input<typeof interviewSetupSchema>;
export type InterviewSetupOutput = z.output<typeof interviewSetupSchema>;
