import { ATTRIBUTIONS } from "@/server/jobs/attribution";

/** MANUAL has no attribution: it marks postings people typed in themselves. */
const BOARDS = Object.values(ATTRIBUTIONS).filter((board) => board !== null);

/** Where the jobs come from. The links are part of the boards' terms. */
export function MarketingBoards() {
  return (
    <section aria-label="Where the jobs come from" className="bg-card">
      <div className="mx-auto flex max-w-7xl flex-col gap-x-12 gap-y-5 px-4 py-10 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <p className="max-w-[17rem] text-sm leading-relaxed text-muted-foreground">
          Postings come from these four boards, and you always apply on the original listing.
        </p>
        <ul className="grid grid-cols-2 gap-x-10 gap-y-3 sm:flex sm:flex-wrap sm:items-center">
          {BOARDS.map((board) => (
            <li key={board.name}>
              <a
                href={board.url}
                target="_blank"
                rel={board.requiresFollowedLink ? "noopener" : "noopener noreferrer"}
                className="inline-block rounded-sm py-1 font-display text-2xl font-bold tracking-tight decoration-marker decoration-4 underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:text-3xl"
              >
                {board.name}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
