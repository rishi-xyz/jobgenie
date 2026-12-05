/**
 * Migrates data from the pre-refactor database into the new schema.
 *
 *   bun run migrate:legacy -- --dry-run     report what would happen
 *   bun run migrate:legacy                  write
 *
 * Reads LEGACY_DATABASE_URL (the old database, read-only) and writes through
 * the new Prisma client to DATABASE_URL. Safe to re-run: every write is an
 * upsert keyed on a natural key.
 *
 * Why there is no --fresh flag: starting over is already `bun run db:reset &&
 * bun run db:seed`. Duplicating that here would mean shipping a second
 * data-destroying code path for no gain.
 *
 * What cannot be carried over
 * ---------------------------
 * OAuth Account rows. The old NextAuth setup used a JWT strategy with no
 * adapter, so no provider tokens or account ids were ever persisted. Users
 * therefore sign in once more after the migration; Better Auth's
 * accountLinking (trustedProviders: google, github) then attaches the new
 * Account row to the migrated User by its verified email, so they keep all
 * their data.
 */
import { Client } from "pg";

import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";

const DRY_RUN = process.argv.includes("--dry-run");

const LEGACY_URL = process.env.LEGACY_DATABASE_URL;
const TARGET_URL = process.env.DATABASE_URL;

if (!LEGACY_URL) {
  console.error(
    "LEGACY_DATABASE_URL is not set.\n" +
      "Point it at the pre-refactor database, e.g.\n" +
      "  LEGACY_DATABASE_URL=postgresql://user:pass@host:5432/old bun run migrate:legacy -- --dry-run",
  );
  process.exit(1);
}
if (!TARGET_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
if (LEGACY_URL === TARGET_URL) {
  console.error("LEGACY_DATABASE_URL and DATABASE_URL are the same database. Refusing to run.");
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: TARGET_URL }) });
const legacy = new Client({ connectionString: LEGACY_URL });

/** "tech-software-development" -> { industry: "tech", subIndustry: "software-development" } */
function splitIndustrySlug(slug: string | null): {
  industry: string | null;
  subIndustry: string | null;
  industrySlug: string | null;
} {
  if (!slug) return { industry: null, subIndustry: null, industrySlug: null };
  const dash = slug.indexOf("-");
  if (dash === -1) return { industry: slug, subIndustry: null, industrySlug: null };
  const subIndustry = slug.slice(dash + 1);
  // The old onboarding form could produce a trailing-dash key such as "tech-"
  // because subIndustry was z.string() with no .min(1). Treat those as having
  // no specialisation rather than importing an empty one.
  if (!subIndustry) return { industry: slug.slice(0, dash), subIndustry: null, industrySlug: null };
  return { industry: slug.slice(0, dash), subIndustry, industrySlug: slug };
}

const DEMAND: Record<string, "LOW" | "MEDIUM" | "HIGH"> = {
  low: "LOW",
  medium: "MEDIUM",
  high: "HIGH",
};
const OUTLOOK: Record<string, "NEGATIVE" | "NEUTRAL" | "POSITIVE"> = {
  negative: "NEGATIVE",
  neutral: "NEUTRAL",
  positive: "POSITIVE",
};

type Stats = Record<string, number>;
const stats: Stats = {};
const bump = (k: string, n = 1) => (stats[k] = (stats[k] ?? 0) + n);

async function main() {
  await legacy.connect();
  console.log(`legacy : ${LEGACY_URL!.replace(/:[^:@/]+@/, ":***@")}`);
  console.log(`target : ${TARGET_URL!.replace(/:[^:@/]+@/, ":***@")}`);
  console.log(DRY_RUN ? "mode   : DRY RUN (no writes)\n" : "mode   : WRITE\n");

  // ---- IndustryInsight -----------------------------------------------------
  // Must precede Profile, which has an FK onto it.
  const insights = await legacy.query<{
    industry: string;
    salaryRanges: unknown[];
    growthRate: number;
    demandLevel: string;
    topSkills: string[];
    marketOutlook: string;
    keyTrends: string[];
    recommendedSkills: string[];
    lastUpdated: Date;
    nextUpdate: Date;
  }>(`SELECT * FROM "IndustryInsight"`);

  for (const row of insights.rows) {
    const demand = DEMAND[String(row.demandLevel).toLowerCase()];
    const outlook = OUTLOOK[String(row.marketOutlook).toLowerCase()];

    // updateUser() seeded placeholder rows with demandLevel/marketOutlook set
    // to the literal string "0" and growthRate 0. They hold no insight, and
    // the new columns are non-nullable enums, so skip them: the dashboard
    // regenerates on first visit.
    if (!demand || !outlook) {
      bump("insights.skipped_placeholder");
      continue;
    }
    const { industrySlug } = splitIndustrySlug(row.industry);
    if (!industrySlug) {
      bump("insights.skipped_bad_slug");
      continue;
    }

    if (!DRY_RUN) {
      const data = {
        salaryRanges: (row.salaryRanges ?? []) as never,
        growthRate: row.growthRate ?? 0,
        demandLevel: demand,
        marketOutlook: outlook,
        topSkills: row.topSkills ?? [],
        keyTrends: row.keyTrends ?? [],
        recommendedSkills: row.recommendedSkills ?? [],
        lastUpdated: row.lastUpdated ?? new Date(),
        nextUpdate: row.nextUpdate ?? new Date(),
      };
      await prisma.industryInsight.upsert({
        where: { slug: industrySlug },
        create: { slug: industrySlug, ...data },
        update: data,
      });
    }
    bump("insights.migrated");
  }

  // ---- User + Profile ------------------------------------------------------
  const users = await legacy.query<{
    id: string;
    authUserId: string;
    email: string;
    name: string | null;
    imageUrl: string | null;
    industry: string | null;
    bio: string | null;
    experience: number | null;
    skills: string[];
    createdAt: Date;
  }>(`SELECT * FROM "User"`);

  /** old User.id -> new User.id */
  const userIdMap = new Map<string, string>();

  for (const row of users.rows) {
    const email = row.email ?? row.authUserId;
    if (!email) {
      bump("users.skipped_no_email");
      continue;
    }

    if (DRY_RUN) {
      userIdMap.set(row.id, "dry-run");
      bump("users.migrated");
      continue;
    }

    const user = await prisma.user.upsert({
      where: { email },
      create: {
        // Better Auth generates its own ids; reuse the legacy uuid so the
        // mapping stays traceable and re-runs are stable.
        id: row.id,
        email,
        name: row.name ?? email.split("@")[0]!,
        // These accounts authenticated via Google/GitHub, both of which verify
        // email, so the address is trustworthy for account linking.
        emailVerified: true,
        image: row.imageUrl,
        createdAt: row.createdAt ?? new Date(),
      },
      update: { name: row.name ?? undefined, image: row.imageUrl ?? undefined },
    });
    userIdMap.set(row.id, user.id);
    bump("users.migrated");

    const { industry, subIndustry, industrySlug } = splitIndustrySlug(row.industry);
    // Only link the FK if the insight row actually exists.
    const insightExists = industrySlug
      ? await prisma.industryInsight.findUnique({ where: { slug: industrySlug } })
      : null;

    const profile = {
      bio: row.bio,
      yearsExperience: row.experience,
      skills: row.skills ?? [],
      industry,
      subIndustry,
      industrySlug: insightExists ? industrySlug : null,
      // The old model had no completion timestamp; having an industry was the
      // onboarding test, so preserve that meaning.
      onboardedAt: row.industry ? (row.createdAt ?? new Date()) : null,
    };
    await prisma.profile.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...profile },
      update: profile,
    });
    bump("profiles.migrated");
  }

  // ---- Resume --------------------------------------------------------------
  const resumes = await legacy.query<{
    id: string;
    userId: string;
    content: string;
    createdAt: Date;
    updatedAt: Date;
  }>(`SELECT * FROM "Resume"`);

  for (const row of resumes.rows) {
    const userId = userIdMap.get(row.userId);
    if (!userId) {
      bump("resumes.skipped_orphan");
      continue;
    }
    if (!DRY_RUN) {
      await prisma.resume.upsert({
        where: { id: row.id },
        create: {
          id: row.id,
          userId,
          title: "Imported resume",
          content: row.content ?? "",
          // The old schema allowed exactly one resume per user, so each
          // imported resume is that user's primary.
          isPrimary: true,
          createdAt: row.createdAt ?? new Date(),
        },
        update: { content: row.content ?? "" },
      });
    }
    bump("resumes.migrated");
    // Resume.atsScore and Resume.feedback are intentionally not carried over:
    // no code path ever wrote to them, so every value is null.
  }

  // ---- CoverLetter ---------------------------------------------------------
  const letters = await legacy.query<{
    id: string;
    userId: string;
    content: string;
    jobDescription: string | null;
    companyName: string;
    jobTitle: string;
    status: string;
    createdAt: Date;
  }>(`SELECT * FROM "CoverLetter"`);

  for (const row of letters.rows) {
    const userId = userIdMap.get(row.userId);
    if (!userId) {
      bump("coverLetters.skipped_orphan");
      continue;
    }
    const status =
      String(row.status).toLowerCase() === "completed"
        ? ("COMPLETED" as const)
        : ("DRAFT" as const);
    if (!DRY_RUN) {
      await prisma.coverLetter.upsert({
        where: { id: row.id },
        create: {
          id: row.id,
          userId,
          companyName: row.companyName,
          jobTitle: row.jobTitle,
          jobDescription: row.jobDescription,
          content: row.content ?? "",
          status,
          createdAt: row.createdAt ?? new Date(),
        },
        update: { content: row.content ?? "", status },
      });
    }
    bump("coverLetters.migrated");
  }

  // ---- Assessment -> QuizAttempt + QuizAnswer ------------------------------
  const assessments = await legacy.query<{
    id: string;
    userId: string;
    quizScore: number;
    questions: unknown[];
    category: string;
    improvementTip: string | null;
    createdAt: Date;
  }>(`SELECT * FROM "Assessment"`);

  for (const row of assessments.rows) {
    const userId = userIdMap.get(row.userId);
    if (!userId) {
      bump("quizzes.skipped_orphan");
      continue;
    }

    const raw = Array.isArray(row.questions) ? row.questions : [];
    const answers = raw.map((q, position) => {
      const item = (typeof q === "string" ? safeJson(q) : q) as Record<string, unknown> | null;
      const prompt = String(item?.question ?? "");
      const correct = String(item?.answer ?? "");
      const explanation = item?.explanation == null ? null : String(item.explanation);

      // `userAnswer` in the legacy payload is unreliable: quiz.tsx sent
      // answers.join(",") and the action indexed that string by position, so
      // the stored value is a single character. `isCorrect` was computed
      // client-side from the real selection and written alongside it, so it is
      // the trustworthy field. Options were never persisted at all.
      const isCorrect = item?.isCorrect === true;

      return {
        position,
        prompt,
        // Options are unrecoverable; keep the correct answer so the review
        // screen still has something meaningful to render.
        options: correct ? [correct] : [],
        correctIndex: 0,
        selectedIndex: isCorrect ? 0 : null,
        isCorrect,
        explanation,
      };
    });

    if (!DRY_RUN) {
      await prisma.quizAttempt.upsert({
        where: { id: row.id },
        create: {
          id: row.id,
          userId,
          category: "TECHNICAL",
          score: row.quizScore ?? 0,
          improvementTip: row.improvementTip,
          createdAt: row.createdAt ?? new Date(),
          answers: { create: answers },
        },
        update: { score: row.quizScore ?? 0, improvementTip: row.improvementTip },
      });
    }
    bump("quizzes.migrated");
    bump("quizAnswers.migrated", answers.length);
  }

  console.log("Summary");
  for (const [k, v] of Object.entries(stats).sort()) {
    console.log(`  ${k.padEnd(34)} ${v}`);
  }
  if (Object.keys(stats).length === 0) console.log("  (nothing found in the legacy database)");
  if (DRY_RUN) console.log("\nDry run: no rows were written.");
  else console.log("\nDone. Existing users must sign in again once to relink their OAuth account.");
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

main()
  .catch((error) => {
    console.error("Migration failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await legacy.end().catch(() => {});
    await prisma.$disconnect().catch(() => {});
  });
