import { z } from "zod";

/**
 * Zod without its eval probe, in the browser (task 2.3).
 *
 * Zod 4 compiles object parsers with `new Function` when it can, and finds out
 * whether it can by trying it once. Under this app's Content-Security-Policy,
 * which allows no eval in production, that probe fails: Zod falls back to its
 * interpreter and every form still works, but the attempt is reported as a
 * CSP violation on each page that validates anything. `jitless` skips the
 * probe and goes straight to the interpreter, which is what it ended up using
 * anyway.
 *
 * Browser only: the server has no CSP, and keeps the compiled parsers.
 * Imported for its side effect by src/provider/theme-provider.tsx, which the
 * root layout mounts on every page, ahead of any form's first parse.
 */
if (typeof window !== "undefined") z.config({ jitless: true });
