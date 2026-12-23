import type { IndexableDocument } from "@/server/rag/indexer";

/**
 * A small labelled corpus for measuring retrieval.
 *
 * Twelve documents and twelve queries, each query naming the documents a
 * person would call relevant. Small enough to read in one sitting and to
 * reason about when a number moves, which matters more here than scale: the
 * purpose is to make a retrieval change *measurable* instead of a matter of
 * taste.
 *
 * The documents are indexed directly rather than through source rows.
 * `document.refId` is a loose reference with no foreign key, so the harness
 * needs no fixture rows in the five source tables.
 */

export const FIXTURE_PREFIX = "fx-";

export const fixtureDocuments: IndexableDocument[] = [
  {
    kind: "JOB",
    refId: "fx-job-platform",
    title: "Platform Engineer — Northwind",
    text: `# Platform Engineer

Northwind · Amsterdam · Remote

## Responsibilities

You will run our container orchestration estate: fifty services on k8s across three regions, deployed with Argo CD. You will own the Terraform modules that describe it.

## Requirements

Strong Kubernetes operations experience. Terraform 1.9 or later. Familiarity with Prometheus and Grafana for observability.`,
    meta: { company: "Northwind", isRemote: true },
  },
  {
    kind: "JOB",
    refId: "fx-job-rust",
    title: "Systems Engineer (Rust) — Cogwheel",
    text: `# Systems Engineer (Rust)

Cogwheel · Berlin · Hybrid

## Responsibilities

Build the ingestion pipeline that feeds our analytics product: Rust, Tokio, and a great deal of care about tail latency.

## Requirements

Rust in production. Comfortable with async runtimes and with profiling allocation-heavy code.`,
    meta: { company: "Cogwheel", isRemote: false },
  },
  {
    kind: "JOB",
    refId: "fx-job-django",
    title: "Backend Engineer (Django) — Lumen",
    text: `# Backend Engineer (Django)

Lumen · Lisbon · Onsite

## Responsibilities

Maintain and extend a large Django application backed by Postgres. Write migrations that do not lock tables.

## Requirements

Python, Django, Postgres. Celery for background work.`,
    meta: { company: "Lumen", isRemote: false },
  },
  {
    kind: "JOB",
    refId: "fx-job-data",
    title: "Analytics Engineer — Vector Foods",
    text: `# Analytics Engineer

Vector Foods · remote within the EU

## Responsibilities

Model our warehouse in dbt, own the Airflow DAGs that load it, and keep the Looker layer honest.

## Requirements

Advanced SQL. dbt. Experience with Snowflake or BigQuery.`,
    meta: { company: "Vector Foods", isRemote: true },
  },
  {
    kind: "JOB",
    refId: "fx-job-tax",
    title: "Tax Technology Analyst — Ledgerly",
    text: `# Tax Technology Analyst

Ledgerly · New York

## Responsibilities

Advise engineering on the capitalisation of software development costs under Section 174, and maintain the models that report it.

## Requirements

Working knowledge of US federal tax rules for software. Excel and SQL.`,
    meta: { company: "Ledgerly", isRemote: false },
  },
  {
    kind: "LEARNING_ITEM",
    refId: "fx-private",
    userId: "fx-user",
    title: "Resume — Dana Okonkwo",
    text: `# Dana Okonkwo

Platform engineer, eight years.

## Experience

### Helios — Senior Platform Engineer

Ran a Kubernetes platform of forty services. Wrote the Terraform modules the whole company deployed through, and cut cluster cost by 30% by right-sizing requests.

### Pelagic — Backend Engineer

Built a Django service for order fulfilment, then rewrote its hot path in Rust when p99 latency became the product's main complaint.

## Skills

Kubernetes, Terraform, Prometheus, Rust, Python, Postgres.`,
  },
  {
    kind: "LEARNING_ITEM",
    refId: "fx-learn-k8s",
    title: "Kubernetes the hard way",
    text: `# Kubernetes the hard way

GitHub · repo · hard · 480 min

## Skills

Kubernetes, etcd, TLS

Bootstrap a cluster by hand, component by component, with no installer hiding the parts.`,
    meta: { url: "https://example.com/k8s-hard-way" },
  },
  {
    kind: "LEARNING_ITEM",
    refId: "fx-learn-tokio",
    title: "Asynchronous Rust and the Tokio runtime",
    text: `# Asynchronous Rust and the Tokio runtime

Rust Foundation · doc · medium · 240 min

## Skills

Rust, Tokio, async

Futures, tasks, and what the scheduler actually does when you await.`,
    meta: { url: "https://example.com/async-rust" },
  },
  {
    kind: "LEARNING_ITEM",
    refId: "fx-learn-dbt",
    title: "Analytics engineering with dbt",
    text: `# Analytics engineering with dbt

dbt Labs · course · easy · 300 min

## Skills

dbt, SQL, data modelling

Sources, models, tests and documentation for a warehouse.`,
    meta: { url: "https://example.com/dbt" },
  },
  {
    kind: "INDUSTRY_INSIGHT",
    refId: "fx-insight-tech",
    title: "Industry outlook: tech-platform-engineering",
    text: `# Industry outlook: tech-platform-engineering

Growth rate: 9% per year · Demand: high · Outlook: positive

## In-demand skills

Kubernetes, Terraform, Go

## Key trends

- Platform teams are consolidating tooling onto internal developer portals
- Cost control has replaced growth as the first question asked of a platform

## Recommended skills

OpenTelemetry, Backstage`,
    meta: { industrySlug: "tech-platform-engineering" },
  },
  {
    kind: "INDUSTRY_UPDATE",
    refId: "fx-update-pg18",
    title: "Postgres 18 ships asynchronous IO",
    text: `# Postgres 18 ships asynchronous IO

Postgres Weekly · tool release · 2026-09-25

Sequential scans and index builds now issue overlapping IO, which on NVMe shows up as a large improvement on analytical queries.`,
    meta: { url: "https://example.com/pg18" },
  },
  {
    kind: "INDUSTRY_UPDATE",
    refId: "fx-update-174",
    title: "Section 174 amortisation guidance updated",
    text: `# Section 174 amortisation guidance updated

Tax Notes · regulation · 2026-08-14

The latest guidance narrows which software development costs must be amortised over five years rather than expensed in the year incurred.`,
    meta: { url: "https://example.com/174" },
  },
];

export type LabelledQuery = {
  query: string;
  /** refIds a person would call relevant, most relevant first. */
  relevant: string[];
  /** What this query is testing, for the report. */
  note: string;
};

export const labelledQueries: LabelledQuery[] = [
  {
    query: "kubernetes terraform platform engineering",
    relevant: ["fx-job-platform", "fx-private", "fx-insight-tech", "fx-learn-k8s"],
    note: "plain topical query, several corpora",
  },
  {
    query: "k8s",
    relevant: ["fx-job-platform"],
    note: "rare exact token the embedding blurs; FTS territory",
  },
  {
    query: "Terraform 1.9",
    relevant: ["fx-job-platform"],
    note: "versioned tool name",
  },
  {
    query: "Section 174 software amortisation",
    relevant: ["fx-update-174", "fx-job-tax"],
    note: "legal citation; exact tokens matter",
  },
  {
    query: "rust tokio async runtime tail latency",
    relevant: ["fx-job-rust", "fx-learn-tokio", "fx-private"],
    note: "multi-token technical query",
  },
  {
    query: "django postgres migrations celery",
    relevant: ["fx-job-django", "fx-private"],
    note: "stack-specific",
  },
  {
    query: "dbt airflow warehouse modelling",
    relevant: ["fx-job-data", "fx-learn-dbt"],
    note: "analytics stack",
  },
  {
    query: "remote jobs in the european union",
    relevant: ["fx-job-data", "fx-job-platform"],
    note: "phrasing that appears verbatim in only one document",
  },
  {
    query: "cost control on a platform team",
    relevant: ["fx-insight-tech", "fx-private"],
    note: "paraphrase; needs more than keyword overlap",
  },
  {
    query: "postgres asynchronous io nvme",
    relevant: ["fx-update-pg18"],
    note: "single clearly correct answer",
  },
  {
    query: "prometheus grafana observability",
    relevant: ["fx-job-platform", "fx-private"],
    note: "tooling named in two documents",
  },
  {
    query: "what has dana shipped in rust",
    relevant: ["fx-private"],
    note: "question-shaped query against a private document",
  },
];
