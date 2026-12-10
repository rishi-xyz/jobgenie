/**
 * The ATS audit: deterministic, explainable, free.
 *
 * An applicant tracking system does not read a resume the way a person does.
 * It looks for an email address, recognisable section headings, parseable
 * dates, and plain text it can turn into fields. Those are facts about a
 * document, not opinions about a career — so they are checked here in code
 * rather than guessed by a model.
 *
 * That matters for three reasons. The score is reproducible: the same resume
 * always scores the same, so a user can fix one thing and watch the number
 * move. It is explainable down to the individual check, instead of being a
 * number a model asserted. And it costs no tokens, which means it still works
 * when the daily quota is gone.
 *
 * The model's job is the part a model is good at — judging whether the writing
 * is any good — and it is given this audit as context rather than being asked
 * to invent it.
 *
 * No "server-only" import: this is pure string work, and the resume editor
 * runs the same audit in the browser as you type.
 */

export type AtsCheckId =
  | "email"
  | "phone"
  | "links"
  | "sections"
  | "dates"
  | "bullets"
  | "quantified"
  | "length"
  | "parseable"
  | "skills"
  | "action-verbs";

export type AtsCheck = {
  id: AtsCheckId;
  label: string;
  passed: boolean;
  /** What was found, or what is missing. Shown next to the check. */
  detail: string;
  /** Share of the score this check carries. */
  weight: number;
  /** HIGH means an ATS may fail to parse the document at all. */
  severity: "HIGH" | "MEDIUM" | "LOW";
};

export type AtsAudit = {
  /** 0-100, the weighted share of checks that passed. */
  score: number;
  checks: AtsCheck[];
  wordCount: number;
  /** The headings found, lowercased. */
  sections: string[];
};

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]{2,}/;
/** Deliberately loose: international formats vary more than any regex. */
const PHONE = /(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}/;
const URL = /(https?:\/\/|www\.)[^\s)]+|(?:linkedin\.com|github\.com)\/[^\s)]+/i;

/** What an ATS expects to see as a heading, and the synonyms people use. */
const SECTION_SYNONYMS: Record<string, string[]> = {
  experience: ["experience", "employment", "work history", "professional experience", "career"],
  education: ["education", "academic", "qualifications", "degrees"],
  skills: ["skills", "technical skills", "competencies", "technologies", "expertise"],
  summary: ["summary", "profile", "objective", "about"],
};

/**
 * Dates an ATS can read: "2021 - 2024", "Jan 2021 – Present", "03/2021".
 * A bare year on its own is not enough; a range is what gets parsed into a
 * tenure.
 */
const DATE_RANGE =
  /(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*)?\d{4}\s*(?:-|–|—|to)\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*)?(?:\d{4}|present|current|now)/i;

/** Markup an ATS either drops or mangles. */
const UNPARSEABLE = [
  { pattern: /^\s*\|.*\|\s*$/m, label: "a table" },
  { pattern: /!\[[^\]]*\]\([^)]*\)/, label: "an image" },
  { pattern: /<(img|table|svg|canvas)\b/i, label: "embedded HTML" },
  { pattern: /[─-╿▀-▟]/, label: "box-drawing characters" },
];

const ACTION_VERBS = [
  "built",
  "led",
  "shipped",
  "designed",
  "owned",
  "drove",
  "launched",
  "migrated",
  "reduced",
  "increased",
  "improved",
  "automated",
  "scaled",
  "delivered",
  "created",
  "developed",
  "implemented",
  "architected",
  "mentored",
  "introduced",
  "rewrote",
  "cut",
  "grew",
  "ran",
  "established",
  "negotiated",
  "coordinated",
  "managed",
  "analysed",
  "analyzed",
  "optimised",
  "optimized",
  "refactored",
  "debugged",
  "deployed",
  "maintained",
  "tested",
  "documented",
];

function headings(markdown: string): string[] {
  const found: string[] = [];

  for (const line of markdown.split("\n")) {
    // Markdown headings, and the bare-line-in-capitals style people type in
    // Word and paste in here.
    const hash = /^#{1,6}\s+(.+?)\s*$/.exec(line);
    if (hash) {
      found.push(hash[1].toLowerCase());
      continue;
    }

    const bold = /^\*\*(.+?)\*\*:?\s*$/.exec(line.trim());
    if (bold) {
      found.push(bold[1].toLowerCase());
      continue;
    }

    const trimmed = line.trim();
    if (
      trimmed.length > 2 &&
      trimmed.length < 40 &&
      trimmed === trimmed.toUpperCase() &&
      /[A-Z]/.test(trimmed)
    ) {
      found.push(trimmed.toLowerCase());
    }
  }

  return found;
}

function bulletLines(markdown: string): string[] {
  return markdown
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[-*•]\s+\S/.test(line))
    .map((line) => line.replace(/^[-*•]\s+/, ""));
}

export function auditResume(markdown: string): AtsAudit {
  const text = markdown ?? "";
  const found = headings(text);
  const bullets = bulletLines(text);
  const words = text.split(/\s+/).filter(Boolean);

  const missingSections = Object.entries(SECTION_SYNONYMS)
    .filter(([, synonyms]) => !found.some((heading) => synonyms.some((s) => heading.includes(s))))
    .map(([name]) => name);

  /**
   * A metric is a number that means something: a percentage, a money amount, a
   * multiplier, or a count with a unit. A bare "2021" in a date is not an
   * achievement, which is why years are excluded.
   */
  const quantified = bullets.filter((bullet) =>
    /(\d+(?:\.\d+)?\s*%|[$£€]\s?\d|\b\d+(?:\.\d+)?\s?(?:x|k|m|bn|million|billion)\b|\b\d+\s+[a-z]{3,})/i.test(
      // Years are stripped first, so "joined in 2021" is not an achievement.
      bullet.replace(/\b(?:19|20)\d{2}\b/g, ""),
    ),
  );

  const withActionVerb = bullets.filter((bullet) => {
    const first =
      bullet
        .toLowerCase()
        .replace(/^[^a-z]+/, "")
        .split(/\s+/)[0] ?? "";
    return ACTION_VERBS.includes(first.replace(/[^a-z]/g, ""));
  });

  const unparseable = UNPARSEABLE.filter((rule) => rule.pattern.test(text));

  // Skills, from the skills section's own lines rather than the whole document.
  const skillsBlock = sectionBody(text, SECTION_SYNONYMS.skills);
  const skillCount = skillsBlock
    ? skillsBlock
        .split(/[,;|\n•]/)
        .map((skill) => skill.replace(/^[-*\s]+/, "").trim())
        .filter((skill) => skill.length > 1 && skill.length < 40).length
    : 0;

  const checks: AtsCheck[] = [
    {
      id: "email",
      label: "Email address",
      passed: EMAIL.test(text),
      detail: EMAIL.test(text)
        ? "Found"
        : "No email address. Most systems reject a resume they cannot attach to a contact.",
      weight: 0.15,
      severity: "HIGH",
    },
    {
      id: "phone",
      label: "Phone number",
      passed: PHONE.test(text),
      detail: PHONE.test(text) ? "Found" : "No phone number found.",
      weight: 0.05,
      severity: "LOW",
    },
    {
      id: "links",
      label: "A link to your work",
      passed: URL.test(text),
      detail: URL.test(text) ? "Found" : "No LinkedIn, GitHub or portfolio link.",
      weight: 0.05,
      severity: "LOW",
    },
    {
      id: "sections",
      label: "Standard section headings",
      passed: missingSections.length === 0,
      detail:
        missingSections.length === 0
          ? `Found ${Object.keys(SECTION_SYNONYMS).length} of the headings parsers look for`
          : `Missing: ${missingSections.join(", ")}. Parsers map a resume into fields by heading.`,
      weight: 0.2,
      severity: "HIGH",
    },
    {
      id: "dates",
      label: "Parseable date ranges",
      passed: DATE_RANGE.test(text),
      detail: DATE_RANGE.test(text)
        ? "Found"
        : 'No date range like "2021 - 2024" or "Jan 2021 – Present". Without one, tenure cannot be computed.',
      weight: 0.12,
      severity: "HIGH",
    },
    {
      id: "parseable",
      label: "No tables or images",
      // An empty document contains no tables either, and scoring it 12/100 for
      // that is a number with no meaning behind it.
      passed: words.length > 0 && unparseable.length === 0,
      detail:
        words.length === 0
          ? "There is nothing here to parse."
          : unparseable.length === 0
            ? "Plain text throughout"
            : `Contains ${unparseable.map((rule) => rule.label).join(", ")}, which parsers drop or scramble.`,
      weight: 0.12,
      severity: "HIGH",
    },
    {
      id: "bullets",
      label: "Bullet points",
      passed: bullets.length >= 5,
      detail:
        bullets.length >= 5
          ? `${bullets.length} bullets`
          : `Only ${bullets.length} bullets. Dense paragraphs are read by neither parsers nor people.`,
      weight: 0.08,
      severity: "MEDIUM",
    },
    {
      id: "quantified",
      label: "Quantified achievements",
      // A third of bullets is a realistic bar; every bullet having a number
      // usually means the numbers are invented.
      passed: bullets.length > 0 && quantified.length / bullets.length >= 0.3,
      detail:
        bullets.length === 0
          ? "No bullets to measure."
          : `${quantified.length} of ${bullets.length} bullets carry a number.`,
      weight: 0.08,
      severity: "MEDIUM",
    },
    {
      id: "action-verbs",
      label: "Bullets that start with a verb",
      passed: bullets.length > 0 && withActionVerb.length / bullets.length >= 0.5,
      detail:
        bullets.length === 0
          ? "No bullets to measure."
          : `${withActionVerb.length} of ${bullets.length} start with an action verb.`,
      weight: 0.05,
      severity: "LOW",
    },
    {
      id: "skills",
      label: "A skills section with real skills",
      passed: skillCount >= 5,
      detail:
        skillCount >= 5
          ? `${skillCount} skills listed`
          : `${skillCount} skills found. Keyword matching runs against this section first.`,
      weight: 0.05,
      severity: "MEDIUM",
    },
    {
      id: "length",
      label: "Length",
      passed: words.length >= 250 && words.length <= 1_100,
      detail:
        words.length < 250
          ? `${words.length} words is thin; most roles expect 350-800.`
          : words.length > 1_100
            ? `${words.length} words runs past two pages.`
            : `${words.length} words`,
      weight: 0.05,
      severity: "MEDIUM",
    },
  ];

  const total = checks.reduce((sum, check) => sum + check.weight, 0);
  const earned = checks.reduce((sum, check) => sum + (check.passed ? check.weight : 0), 0);

  return {
    // Rounded to a whole number: a decimal point on a heuristic score implies
    // a precision it does not have.
    score: Math.round((earned / total) * 100),
    checks,
    wordCount: words.length,
    sections: found,
  };
}

/** The text under the first heading matching one of `synonyms`. */
function sectionBody(markdown: string, synonyms: string[]): string | null {
  const lines = markdown.split("\n");

  for (let index = 0; index < lines.length; index++) {
    const heading = /^#{1,6}\s+(.+?)\s*$/.exec(lines[index]);
    if (!heading) continue;
    if (!synonyms.some((synonym) => heading[1].toLowerCase().includes(synonym))) continue;

    const body: string[] = [];
    for (let next = index + 1; next < lines.length; next++) {
      if (/^#{1,6}\s+/.test(lines[next])) break;
      body.push(lines[next]);
    }
    return body.join("\n").trim();
  }

  return null;
}

/** The failed checks, worst first: the fix list the UI leads with. */
export function failedChecks(audit: AtsAudit): AtsCheck[] {
  const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  return audit.checks
    .filter((check) => !check.passed)
    .sort((a, b) => order[a.severity] - order[b.severity] || b.weight - a.weight);
}
