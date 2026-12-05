/**
 * Development seed.
 *
 *   bun run db:seed
 *
 * Idempotent: every write is an upsert on a natural key, so re-running tops up
 * rather than duplicating. The point is that no screen is ever built against an
 * empty database — empty states are then a deliberate thing to test, not the
 * default everyone develops against.
 */
import { PrismaPg } from "@prisma/adapter-pg";

import { industries } from "../src/data/industries.js";
import { scoreJob } from "../src/server/jobs/match.js";
import { slugifySegment } from "../src/lib/industry-slug.js";
import { PrismaClient } from "../src/generated/prisma/client.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is not set");

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

// Shared with the app so a seeded insight slug always matches what
// onboarding and /settings/profile compute for the same industry.
const slugify = slugifySegment;
const days = (n: number) => new Date(Date.now() + n * 86_400_000);
const pick = <T>(arr: readonly T[], i: number): T => arr[i % arr.length]!;

const DEMO_EMAIL = "demo@jobgenie.local";

async function seedIndustryInsights() {
  // One insight per industry, so the dashboard has data for whatever the demo
  // user picks during onboarding. Values are plausible placeholders, not real
  // market data — the AI pipeline replaces them per-industry on refresh.
  const demand = ["LOW", "MEDIUM", "HIGH"] as const;
  const outlook = ["NEGATIVE", "NEUTRAL", "POSITIVE"] as const;

  let count = 0;
  for (const [i, industry] of industries.entries()) {
    const sub = industry.subIndustries[0];
    if (!sub) continue;
    const slug = `${industry.id}-${slugify(sub)}`;
    const data = {
      salaryRanges: [
        { role: "Junior", min: 45_000, median: 60_000, max: 75_000, currency: "USD" },
        { role: "Mid", min: 75_000, median: 100_000, max: 130_000, currency: "USD" },
        { role: "Senior", min: 120_000, median: 155_000, max: 200_000, currency: "USD" },
      ],
      growthRate: 3 + ((i * 7) % 18),
      demandLevel: pick(demand, i + 2),
      marketOutlook: pick(outlook, i + 2),
      topSkills: [
        "Communication",
        "Problem solving",
        pick(industry.subIndustries, 1) ?? "Domain knowledge",
      ],
      keyTrends: ["AI-assisted workflows", "Remote-first hiring", "Consolidation of tooling"],
      recommendedSkills: ["System design", "Data literacy", "Stakeholder management"],
      lastUpdated: new Date(),
      nextUpdate: days(7),
    };
    await prisma.industryInsight.upsert({
      where: { slug },
      create: { slug, ...data },
      update: data,
    });
    count++;
  }
  return count;
}

async function seedJobs() {
  const titles = [
    "Senior Backend Engineer",
    "Frontend Engineer",
    "Full Stack Developer",
    "Platform Engineer",
    "Site Reliability Engineer",
    "Data Engineer",
    "Machine Learning Engineer",
    "DevOps Engineer",
    "Security Engineer",
    "Mobile Engineer (React Native)",
  ];
  const companies = ["Northwind", "Acme Cloud", "Helios Labs", "Bytewright", "Lumen Systems"];
  const stacks = [
    ["TypeScript", "React", "Next.js"],
    ["Go", "Kubernetes", "gRPC"],
    ["Python", "FastAPI", "Postgres"],
    ["Rust", "Tokio", "Postgres"],
    ["Node.js", "AWS", "Terraform"],
  ];
  const sources = ["ARBEITNOW", "REMOTIVE", "JOBICY", "REMOTEOK"] as const;
  const types = ["FULL_TIME", "CONTRACT", "PART_TIME"] as const;
  const locations = ["Remote (EU)", "Remote (US)", "Berlin, DE", "London, UK", "Bengaluru, IN"];

  let count = 0;
  for (let i = 0; i < 50; i++) {
    const title = pick(titles, i);
    // Company varies per block of 10 so that (company, title, location) is
    // unique across all 50: pick(companies, i * 3) collided at i and i+10,
    // which the Job.fingerprint unique index correctly rejected.
    const company = pick(companies, Math.floor(i / titles.length));
    const stack = pick(stacks, i);
    const source = pick(sources, i);
    const sourceId = `seed-${i}`;
    const isRemote = i % 3 !== 0;
    const data = {
      url: `https://example.invalid/jobs/${sourceId}`,
      title,
      company,
      location: pick(locations, i),
      isRemote,
      workMode: (isRemote ? "REMOTE" : i % 2 ? "HYBRID" : "ONSITE") as
        "REMOTE" | "HYBRID" | "ONSITE",
      employmentType: pick(types, i),
      salaryMin: 60_000 + (i % 7) * 10_000,
      salaryMax: 110_000 + (i % 7) * 12_000,
      salaryCurrency: "USD",
      tags: stack,
      descriptionText:
        `${company} is hiring a ${title}. You will work with ${stack.join(", ")}. ` +
        `We care about testing, observability and shipping small changes often. ` +
        `Requirements: ${3 + (i % 5)}+ years of experience, strong ${stack[0]} skills, ` +
        `and comfort owning a service end to end.`,
      publishedAt: days(-(i % 14)),
      fingerprint: `${slugify(company)}:${slugify(title)}:${slugify(pick(locations, i))}`,
    };
    await prisma.job.upsert({
      where: { source_sourceId: { source, sourceId } },
      create: { source, sourceId, ...data },
      update: data,
    });
    count++;
  }
  return count;
}

async function seedLearningItems() {
  const items: Array<{
    title: string;
    url: string;
    type: "COURSE" | "DOC" | "ARTICLE" | "VIDEO" | "BOOK" | "REPO";
    skills: string[];
    minutes: number;
    provider: string;
  }> = [
    {
      title: "TypeScript Handbook",
      url: "https://www.typescriptlang.org/docs/handbook/intro.html",
      type: "DOC",
      skills: ["TypeScript"],
      minutes: 240,
      provider: "Microsoft",
    },
    {
      title: "The Rust Programming Language",
      url: "https://doc.rust-lang.org/book/",
      type: "BOOK",
      skills: ["Rust"],
      minutes: 900,
      provider: "Rust Foundation",
    },
    {
      title: "Kubernetes Up & Running",
      url: "https://kubernetes.io/docs/tutorials/",
      type: "DOC",
      skills: ["Kubernetes"],
      minutes: 480,
      provider: "CNCF",
    },
    {
      title: "Designing Data-Intensive Applications",
      url: "https://dataintensive.net/",
      type: "BOOK",
      skills: ["System Design", "Databases"],
      minutes: 1800,
      provider: "O'Reilly",
    },
    {
      title: "Postgres Indexing Deep Dive",
      url: "https://www.postgresql.org/docs/current/indexes.html",
      type: "DOC",
      skills: ["Postgres", "Databases"],
      minutes: 180,
      provider: "PostgreSQL",
    },
    {
      title: "Next.js App Router Course",
      url: "https://nextjs.org/learn",
      type: "COURSE",
      skills: ["Next.js", "React"],
      minutes: 360,
      provider: "Vercel",
    },
    {
      title: "Go by Example",
      url: "https://gobyexample.com/",
      type: "DOC",
      skills: ["Go"],
      minutes: 300,
      provider: "Community",
    },
    {
      title: "Terraform Associate Tutorials",
      url: "https://developer.hashicorp.com/terraform/tutorials",
      type: "COURSE",
      skills: ["Terraform", "AWS"],
      minutes: 600,
      provider: "HashiCorp",
    },
    {
      title: "Testing JavaScript",
      url: "https://testingjavascript.com/",
      type: "COURSE",
      skills: ["Testing", "JavaScript"],
      minutes: 720,
      provider: "Kent C. Dodds",
    },
    {
      title: "System Design Primer",
      url: "https://github.com/donnemartin/system-design-primer",
      type: "REPO",
      skills: ["System Design"],
      minutes: 900,
      provider: "GitHub",
    },
    {
      title: "OWASP Top Ten",
      url: "https://owasp.org/www-project-top-ten/",
      type: "DOC",
      skills: ["Security"],
      minutes: 120,
      provider: "OWASP",
    },
    {
      title: "SQL Performance Explained",
      url: "https://use-the-index-luke.com/",
      type: "BOOK",
      skills: ["SQL", "Databases"],
      minutes: 420,
      provider: "Markus Winand",
    },
    {
      title: "Observability Engineering",
      url: "https://opentelemetry.io/docs/",
      type: "DOC",
      skills: ["Observability"],
      minutes: 300,
      provider: "OpenTelemetry",
    },
    {
      title: "React Server Components Explained",
      url: "https://react.dev/reference/rsc/server-components",
      type: "ARTICLE",
      skills: ["React"],
      minutes: 45,
      provider: "React",
    },
    {
      title: "Prompt Engineering Guide",
      url: "https://www.promptingguide.ai/",
      type: "DOC",
      skills: ["LLMs", "Prompting"],
      minutes: 240,
      provider: "DAIR.AI",
    },
  ];
  // Pad to ~30 so list views have to paginate.
  const levels = ["EASY", "MEDIUM", "HARD"] as const;
  let count = 0;
  for (const [i, it] of items.entries()) {
    const data = {
      title: it.title,
      provider: it.provider,
      type: it.type,
      skills: it.skills,
      level: pick(levels, i),
      estimatedMinutes: it.minutes,
      summary: `${it.title} — covers ${it.skills.join(", ")}.`,
      publishedAt: days(-(30 + i * 9)),
    };
    await prisma.learningItem.upsert({
      where: { url: it.url },
      create: { url: it.url, ...data },
      update: data,
    });
    count++;
  }
  for (let i = 0; i < 15; i++) {
    const url = `https://example.invalid/learn/${i}`;
    const data = {
      title: `Deep dive ${i + 1}: ${pick(["Caching", "Queues", "Tracing", "Auth", "Indexing"], i)}`,
      provider: "Community",
      type: "ARTICLE" as const,
      skills: [pick(["Caching", "Queues", "Observability", "Security", "Databases"], i)],
      level: pick(levels, i + 1),
      estimatedMinutes: 30 + i * 10,
      summary: "Seeded filler so list views paginate during development.",
      publishedAt: days(-(5 + i * 3)),
    };
    await prisma.learningItem.upsert({ where: { url }, create: { url, ...data }, update: data });
    count++;
  }
  return count;
}

async function seedDemoUser() {
  const slug = "tech-software-development";
  const user = await prisma.user.upsert({
    where: { email: DEMO_EMAIL },
    create: {
      id: "demo-user",
      email: DEMO_EMAIL,
      name: "Demo User",
      emailVerified: true,
      role: "user",
    },
    update: {},
  });

  const insight = await prisma.industryInsight.findUnique({ where: { slug } });
  const profile = {
    headline: "Backend engineer who likes boring, observable systems",
    bio: "Six years building services in TypeScript and Go. Happiest close to the database.",
    yearsExperience: 6,
    seniority: "SENIOR" as const,
    location: "Bengaluru, IN",
    workMode: "REMOTE" as const,
    // Minor units, as the column's doc comment says and /settings/profile
    // writes it (input × 100). As 140_000 this read as a $1,400 target, so
    // every posting scored as "above your target".
    salaryExpectation: 14_000_000,
    salaryCurrency: "USD",
    industry: "tech",
    subIndustry: "software-development",
    industrySlug: insight ? slug : null,
    skills: ["TypeScript", "Go", "Postgres", "Kubernetes", "gRPC"],
    targetRoles: ["Senior Backend Engineer", "Platform Engineer"],
    onboardedAt: new Date(),
  };
  await prisma.profile.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...profile },
    update: profile,
  });

  // --- resume ---
  const resumeContent = [
    "## Demo User",
    "",
    "backend engineer · bengaluru · remote",
    "",
    "### Professional Summary",
    "",
    "Six years building and operating backend services. Comfortable owning a service",
    "from schema design through to on-call.",
    "",
    "### Skills",
    "",
    "TypeScript, Go, Postgres, Kubernetes, gRPC, Terraform",
    "",
    "### Work Experience",
    "",
    "**Senior Backend Engineer @ Northwind** (2022 - Present)",
    "",
    "- Cut p99 checkout latency from 1.8s to 240ms by removing an N+1 across three services.",
    "- Owned the migration of 40 services from a shared Postgres to per-service schemas.",
    "",
    "**Backend Engineer @ Bytewright** (2019 - 2022)",
    "",
    "- Built the billing reconciliation job that closed a 0.4% revenue leak.",
  ].join("\n");

  const resume = await prisma.resume.upsert({
    where: { id: "demo-resume" },
    create: {
      id: "demo-resume",
      userId: user.id,
      title: "Backend engineer resume",
      content: resumeContent,
      isPrimary: true,
    },
    update: { content: resumeContent },
  });

  await prisma.resumeVersion.upsert({
    where: { resumeId_version: { resumeId: resume.id, version: 1 } },
    create: { resumeId: resume.id, version: 1, content: resumeContent, note: "Seeded baseline" },
    update: {},
  });

  // --- cover letters ---
  const jobs = await prisma.job.findMany({ take: 3, orderBy: { sourceId: "asc" } });
  for (const [i, job] of jobs.entries()) {
    await prisma.coverLetter.upsert({
      where: { id: `demo-letter-${i}` },
      create: {
        id: `demo-letter-${i}`,
        userId: user.id,
        jobId: job.id,
        companyName: job.company,
        jobTitle: job.title,
        jobDescription: job.descriptionText,
        content: `Dear ${job.company} team,\n\nI am applying for ${job.title}...`,
        tone: pick(["PROFESSIONAL", "ENTHUSIASTIC", "CONCISE"] as const, i),
        status: i === 0 ? "COMPLETED" : "DRAFT",
      },
      update: {},
    });
  }

  // --- applications across the funnel ---
  const stages = ["SAVED", "APPLIED", "SCREEN", "INTERVIEW", "OFFER", "REJECTED"] as const;
  const appJobs = await prisma.job.findMany({
    take: stages.length,
    orderBy: { fingerprint: "asc" },
  });
  for (const [i, job] of appJobs.entries()) {
    const stage = pick(stages, i);
    const application = await prisma.application.upsert({
      where: { userId_jobId: { userId: user.id, jobId: job.id } },
      create: {
        userId: user.id,
        jobId: job.id,
        stage,
        appliedAt: stage === "SAVED" ? null : days(-(10 - i)),
        nextActionAt: stage === "INTERVIEW" ? days(2) : null,
        nextAction: stage === "INTERVIEW" ? "Prepare system design round" : null,
      },
      update: { stage },
    });
    // ApplicationEvent has no natural key, so a bare createMany duplicated the
    // row on every re-run. A deterministic id keeps the seed idempotent.
    await prisma.applicationEvent.upsert({
      where: { id: `demo-event-${i}` },
      create: {
        id: `demo-event-${i}`,
        applicationId: application.id,
        toStage: stage,
        note: "Seeded",
      },
      update: {},
    });
  }

  // --- quiz history, including a wrong answer so review screens have content ---
  for (let i = 0; i < 4; i++) {
    const id = `demo-quiz-${i}`;
    const existing = await prisma.quizAttempt.findUnique({ where: { id } });
    if (existing) continue;
    await prisma.quizAttempt.create({
      data: {
        id,
        userId: user.id,
        category: pick(["TECHNICAL", "BEHAVIOURAL", "SYSTEM_DESIGN"] as const, i),
        difficulty: pick(["EASY", "MEDIUM", "HARD"] as const, i),
        score: 60 + i * 10,
        durationSeconds: 300 + i * 60,
        improvementTip:
          i === 0
            ? "Revisit index selectivity: two answers confused covering and partial indexes."
            : null,
        createdAt: days(-(20 - i * 5)),
        answers: {
          create: [
            {
              position: 0,
              prompt: "Which index type suits a high-cardinality equality lookup?",
              options: ["B-tree", "GIN", "BRIN", "Hash"],
              correctIndex: 0,
              selectedIndex: 0,
              isCorrect: true,
              explanation: "B-tree handles equality and range on high-cardinality columns.",
            },
            {
              position: 1,
              prompt: "What does REPEATABLE READ prevent that READ COMMITTED does not?",
              options: ["Dirty reads", "Non-repeatable reads", "Phantom reads", "Lost updates"],
              correctIndex: 1,
              selectedIndex: 2,
              isCorrect: false,
              explanation: "It prevents non-repeatable reads; phantoms need SERIALIZABLE.",
            },
          ],
        },
      },
    });
  }

  // --- skill gaps + a learning plan built from them ---
  const gaps = [
    { skill: "Rust", importance: 0.42, currentLevel: 0.1 },
    { skill: "System Design", importance: 0.78, currentLevel: 0.55 },
    { skill: "Terraform", importance: 0.36, currentLevel: 0.2 },
  ];
  for (const gap of gaps) {
    await prisma.skillGap.upsert({
      where: { userId_skill: { userId: user.id, skill: gap.skill } },
      create: { userId: user.id, ...gap },
      update: gap,
    });
  }

  const planItems = await prisma.learningItem.findMany({
    where: { skills: { hasSome: ["Rust", "System Design", "Terraform"] } },
    take: 4,
  });
  if (planItems.length) {
    const plan = await prisma.learningPlan.upsert({
      where: { id: "demo-plan" },
      create: {
        id: "demo-plan",
        userId: user.id,
        title: "Close the gap on system design and Rust",
        rationale: "Both appear in most of your matched Senior Backend roles.",
      },
      update: {},
    });
    for (const [i, item] of planItems.entries()) {
      await prisma.learningPlanItem.upsert({
        where: { planId_itemId: { planId: plan.id, itemId: item.id } },
        create: {
          planId: plan.id,
          itemId: item.id,
          position: i,
          targetSkill: item.skills[0],
          completedAt: i === 0 ? days(-3) : null,
        },
        update: {},
      });
    }
  }

  // --- job matches, so /jobs has scores on first load ---
  /**
   * Scored by the real engine rather than by `95 - i * 4`.
   *
   * The hand-written version drifted the moment the engine existed: its
   * reasons used a `SKILL_OVERLAP` kind the engine never emits and weights on
   * a 0-1 scale where the engine reports points out of 100, so every seeded
   * card rendered differently from every computed one. Seeding through
   * `scoreJob` means the demo data is the same shape as production data, and
   * a change to the weights shows up in development immediately.
   *
   * No embedding is passed: the seed has no vectors, which is exactly the
   * state a fresh install is in before the first `cron:embeddings:backfill`.
   */
  /**
   * Replaced, not topped up. Which 12 postings are "most recent" changes every
   * time ingestion runs, so upserting by (user, job) left the previous run's
   * rows behind — and after the matcher landed, a seeded database held two
   * generations of reasons in two different shapes at once.
   */
  await prisma.jobMatch.deleteMany({ where: { userId: user.id } });

  const pool = await prisma.job.findMany({ take: 200, orderBy: { publishedAt: "desc" } });
  const candidate = {
    skills: profile.skills,
    targetRoles: profile.targetRoles,
    seniority: profile.seniority,
    yearsExperience: profile.yearsExperience,
    location: profile.location,
    workMode: profile.workMode,
    salaryExpectation: profile.salaryExpectation,
    salaryCurrency: profile.salaryCurrency,
  };

  /**
   * The best twelve of a wider pool, not the newest twelve. Scoring only the
   * most recent postings left the demo dashboard topping out in the forties,
   * since which jobs happen to be newest has nothing to do with this profile.
   */
  const matchJobs = pool
    .map((job) => ({ job, result: scoreJob(candidate, job, null) }))
    .sort((a, b) => b.result.score - a.result.score)
    .slice(0, 12);

  for (const { job, result } of matchJobs) {
    await prisma.jobMatch.upsert({
      where: { userId_jobId: { userId: user.id, jobId: job.id } },
      create: {
        userId: user.id,
        jobId: job.id,
        score: result.score,
        reasons: result.reasons,
        missingSkills: result.missingSkills,
      },
      update: {
        score: result.score,
        reasons: result.reasons,
        missingSkills: result.missingSkills,
      },
    });
  }

  // --- usage, so the quota meter is not empty ---
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  await prisma.dailyUsage.upsert({
    where: { userId_day: { userId: user.id, day: today } },
    create: { userId: user.id, day: today, tokensUsed: 7_430, requestCount: 9 },
    update: {},
  });

  return user.email;
}

async function main() {
  const insights = await seedIndustryInsights();
  const jobs = await seedJobs();
  const learning = await seedLearningItems();
  const email = await seedDemoUser();

  console.log("Seeded:");
  console.log(`  industry insights   ${insights}`);
  console.log(`  jobs                ${jobs}`);
  console.log(`  learning items      ${learning}`);
  console.log(`  demo user           ${email}`);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
