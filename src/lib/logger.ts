import pino from "pino";

import { env } from "@/env";

/**
 * Structured server-side logger.
 *
 * `redact` is the important part: AI provider keys, BYOK ciphertext, session
 * cookies and OAuth secrets must never reach a log sink. Add to this list
 * whenever a new secret-bearing field appears rather than trusting call sites
 * to remember.
 */
export const logger = pino({
  // `?? "info"` is not redundant: SKIP_ENV_VALIDATION bypasses zod entirely,
  // so the schema's `.default("info")` never runs and this would be undefined
  // — which pino rejects outright. That path is taken by the Docker image
  // build and by CI typechecks.
  level: env.LOG_LEVEL ?? "info",
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "apiKey",
      "api_key",
      "key",
      "secret",
      "token",
      "password",
      "ciphertext",
      "*.apiKey",
      "*.secret",
      "*.token",
      "*.ciphertext",
    ],
    censor: "[redacted]",
  },
  transport:
    env.NODE_ENV === "development"
      ? { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss" } }
      : undefined,
});

/** Child logger tagged with a subsystem name, e.g. `log("ai")`. */
export const log = (subsystem: string) => logger.child({ subsystem });
