/**
 * What to ask the sources for.
 *
 * Two maps, both deliberately small and hand-written.
 *
 * `INDUSTRY_QUERIES` turns an industry into search terms. It is a guess about
 * vocabulary, not about facts: the results are real stories either way, and a
 * term that returns nothing costs one HTTP call and shows nothing. Where an
 * industry's news does not live on Hacker News — construction, hospitality —
 * the digest says it found little rather than filling the page with
 * tech stories, because a wrong update is worse than an empty section.
 *
 * `SKILL_TAGS` maps a skill as a job posting spells it to the tag dev.to files
 * it under. Only the cases where they differ are listed; everything else is
 * lowercased and stripped, which is already what dev.to's tags look like.
 *
 * No `server-only`: the gap radar renders these labels on the client.
 */

export const INDUSTRY_QUERIES: Record<string, string[]> = {
  tech: ["kubernetes", "typescript", "postgres", "rust", "llm"],
  finance: ["fintech", "payments", "banking api", "stablecoin"],
  healthcare: ["healthcare data", "hipaa", "medical imaging ai", "ehr"],
  manufacturing: ["manufacturing automation", "robotics", "supply chain software"],
  retail: ["ecommerce platform", "retail analytics", "checkout"],
  media: ["streaming", "publishing platform", "creator economy"],
  education: ["edtech", "online learning", "university ai"],
  energy: ["grid software", "solar", "battery storage"],
  consulting: ["consulting ai", "professional services automation"],
  telecom: ["5g", "network operator", "fiber"],
  transportation: ["logistics software", "autonomous driving", "fleet"],
  agriculture: ["agtech", "precision agriculture"],
  construction: ["construction tech", "bim", "prefab"],
  hospitality: ["booking platform", "restaurant tech"],
  nonprofit: ["nonprofit technology", "open data", "civic tech"],
};

/** dev.to files these under a tag the posting would not use. */
const SKILL_TAGS: Record<string, string> = {
  "node.js": "node",
  nodejs: "node",
  "next.js": "nextjs",
  "vue.js": "vue",
  "c#": "csharp",
  "c++": "cpp",
  ".net": "dotnet",
  golang: "go",
  postgresql: "postgres",
  "amazon web services": "aws",
  "google cloud": "gcp",
  "google cloud platform": "gcp",
  "machine learning": "machinelearning",
  "artificial intelligence": "ai",
  "ci/cd": "cicd",
  "github actions": "githubactions",
  "react native": "reactnative",
  typescript: "typescript",
  javascript: "javascript",
};

/**
 * The tag to search, or null when the skill cannot be one.
 *
 * dev.to tags are alphanumeric, so a skill that reduces to nothing — "C++"
 * without its mapping, say — has no tag to search rather than a tag that
 * matches everything.
 */
export function tagForSkill(skill: string): string | null {
  const key = skill.trim().toLowerCase();
  const mapped = SKILL_TAGS[key];
  if (mapped) return mapped;

  const slug = key.replace(/[^a-z0-9]/g, "");
  return slug.length >= 2 ? slug : null;
}

export function queriesForIndustry(industrySlug: string | null): string[] {
  if (!industrySlug) return INDUSTRY_QUERIES.tech;
  return INDUSTRY_QUERIES[industrySlug] ?? [];
}
