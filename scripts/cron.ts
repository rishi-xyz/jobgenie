/**
 * Runs a scheduled task from the command line:
 *
 *   bun run cron jobs:ingest
 *   bun run cron embeddings:backfill
 *   bun run cron                      # lists the tasks
 *
 * The `--conditions=react-server` in the package script is not decoration: the
 * server modules below import `server-only`, whose default entry throws by
 * design. Next's bundler resolves it to an empty module through that export
 * condition; Bun needs to be told to do the same, or every one of these tasks
 * fails at import time with "cannot be imported from a Client Component".
 *
 * This is the same code path the HTTP endpoint takes, minus the bearer token,
 * which matters for two reasons: a task can be exercised locally without a
 * deployed scheduler, and a one-off catch-up run after a deploy or an outage
 * does not need the secret to be pasted into a terminal.
 */

import { CRON_TASKS, CRON_TASK_NAMES, isCronTaskName, runCronTask } from "@/server/cron/tasks";

function usage(): never {
  console.error("Usage: bun run cron <task>\n\nTasks:");
  for (const name of CRON_TASK_NAMES) {
    console.error(`  ${name.padEnd(22)} ${CRON_TASKS[name].description}`);
  }
  process.exit(1);
}

const [task] = process.argv.slice(2);
if (!task) usage();
if (!isCronTaskName(task)) {
  console.error(`Unknown task: ${task}\n`);
  usage();
}

// Ctrl-C aborts the task rather than killing the process mid-write: every task
// takes a signal, and a half-written backfill is what embeddings:repair exists
// to clean up.
const controller = new AbortController();
process.on("SIGINT", () => {
  console.error("\naborting…");
  controller.abort(new Error("interrupted"));
});

const result = await runCronTask(task, { signal: controller.signal });
console.log(JSON.stringify(result, null, 2));
process.exit(result.status === "ok" ? 0 : 1);
