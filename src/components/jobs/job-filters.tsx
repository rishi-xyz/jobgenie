"use client";

import { Search, X } from "lucide-react";
import { useQueryStates } from "nuqs";
import { useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { attributionFor } from "@/server/jobs/attribution";
import { jobSearchParams } from "@/lib/job-search-params";
import { formatEmploymentType } from "@/lib/job-format";
import type { EmploymentType, JobSource } from "@/generated/prisma/enums";

/**
 * The filter bar.
 *
 * State lives in the URL, through the same parser map the page parses with, so
 * a filtered search is a link: shareable, bookmarkable, and intact after a
 * refresh or a trip to a posting and back. Component state would lose all of
 * that, and the server could not read it at all.
 *
 * `shallow: false` is the important part. By default nuqs updates the URL
 * without telling the server, which is right for a client-filtered list and
 * wrong here: filtering happens in Postgres, so the server component has to
 * re-run. `useTransition` gives that round trip a visible pending state.
 */

const WITHIN_OPTIONS = [
  { value: "0", label: "Any time" },
  { value: "1", label: "Last 24 hours" },
  { value: "3", label: "Last 3 days" },
  { value: "7", label: "Last week" },
  { value: "30", label: "Last month" },
];

const SORT_OPTIONS = [
  { value: "match", label: "Best match" },
  { value: "recent", label: "Most recent" },
  { value: "salary", label: "Highest salary" },
  { value: "relevance", label: "Most relevant" },
];

export function JobFilters({
  sources,
  employmentTypes,
  tags,
}: {
  sources: { source: JobSource; count: number }[];
  employmentTypes: EmploymentType[];
  tags: { tag: string; count: number }[];
}) {
  const [pending, startTransition] = useTransition();
  const [filters, setFilters] = useQueryStates(jobSearchParams, {
    shallow: false,
    startTransition,
    // Every filter change resets to the first page: page 7 of a different
    // result set is a different, usually empty, set of postings.
    clearOnDefault: true,
  });

  function toggle<T extends string>(current: T[], value: T): T[] {
    return current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
  }

  const active =
    filters.q.length > 0 ||
    filters.remote ||
    filters.source.length > 0 ||
    filters.type.length > 0 ||
    filters.tag.length > 0 ||
    filters.salary !== null ||
    filters.within !== null ||
    filters.score !== null ||
    filters.saved;

  return (
    <div className="space-y-3" data-pending={pending ? "" : undefined}>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get("q") ?? "").trim();
          void setFilters({ q: value || null, page: null });
        }}
      >
        <div className="relative min-w-[16rem] flex-1">
          <Search
            className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          {/**
           * Uncontrolled, and submitted rather than synced on every keystroke:
           * each change is a full-text search plus a count query in Postgres,
           * so per-character filtering would be one round trip per letter
           * typed. The `key` makes "Clear filters" reset the box, which is the
           * one case where the URL has to win over what was typed.
           */}
          <Input
            key={filters.q}
            name="q"
            defaultValue={filters.q}
            placeholder="Search titles, companies, skills…"
            aria-label="Search postings"
            className="pl-9"
          />
        </div>

        <Select
          value={filters.sort}
          onValueChange={(value) =>
            void setFilters({ sort: value as typeof filters.sort, page: null })
          }
        >
          <SelectTrigger className="w-[11rem]" aria-label="Sort postings">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={String(filters.within ?? 0)}
          onValueChange={(value) => void setFilters({ within: Number(value) || null, page: null })}
        >
          <SelectTrigger className="w-[10rem]" aria-label="Filter by date posted">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {WITHIN_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button type="submit" disabled={pending}>
          Search
        </Button>
      </form>

      <div className="flex flex-wrap items-center gap-1.5">
        <FilterChip
          label="Remote only"
          active={filters.remote}
          onClick={() => void setFilters({ remote: !filters.remote || null, page: null })}
        />
        <FilterChip
          label="Strong matches"
          title="Scored 60 or above for your profile"
          active={filters.score !== null}
          onClick={() => void setFilters({ score: filters.score ? null : 60, page: null })}
        />
        <FilterChip
          label="Saved"
          active={filters.saved}
          onClick={() => void setFilters({ saved: !filters.saved || null, page: null })}
        />

        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />

        {employmentTypes.map((type) => (
          <FilterChip
            key={type}
            label={formatEmploymentType(type)}
            active={filters.type.includes(type)}
            onClick={() => void setFilters({ type: toggle(filters.type, type), page: null })}
          />
        ))}

        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />

        {sources.map(({ source, count }) => (
          <FilterChip
            key={source}
            label={`${attributionFor(source)?.name ?? source} (${count})`}
            active={filters.source.includes(source)}
            onClick={() => void setFilters({ source: toggle(filters.source, source), page: null })}
          />
        ))}

        {active ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() =>
              void setFilters({
                q: null,
                remote: null,
                source: null,
                type: null,
                mode: null,
                tag: null,
                salary: null,
                within: null,
                score: null,
                saved: null,
                page: null,
              })
            }
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Clear filters
          </Button>
        ) : null}
      </div>

      {tags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {tags.map(({ tag }) => (
            <button
              key={tag}
              type="button"
              onClick={() => void setFilters({ tag: toggle(filters.tag, tag), page: null })}
            >
              <Badge variant={filters.tag.includes(tag) ? "default" : "outline"}>{tag}</Badge>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function FilterChip({
  label,
  active,
  title,
  onClick,
}: {
  label: string;
  active: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={active ? "default" : "outline"}
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className="h-7 rounded-full px-3 text-xs"
    >
      {label}
    </Button>
  );
}
