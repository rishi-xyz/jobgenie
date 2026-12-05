/**
 * Stub for Next.js's `server-only` marker package.
 *
 * `import "server-only"` is resolved by the Next bundler, which turns a client
 * import of such a module into a build error. It is not a real package, so a
 * plain Node test runner cannot resolve it. Aliasing it to this empty module in
 * vitest.config.ts lets the server modules be unit-tested while the guarantee
 * it provides still holds for the actual build.
 */
export {};
