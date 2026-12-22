/**
 * Grants or revokes the admin role (task 7.2):
 *
 *   bun run admin grant you@example.com
 *   bun run admin revoke you@example.com
 *   bun run admin list
 *
 * A CLI and not a page on purpose: the first admin cannot be made through an
 * admin page, and `role` is server-owned (`input: false` in src/lib/auth.ts),
 * so a database-side tool with shell access to the deployment is the honest
 * root of trust. The user must have signed in once, so the row exists.
 *
 * `requireAdmin()` reads the role from the database on every request, so a
 * change takes effect on the user's next page load, cookie cache or not.
 */

import { client } from "@/lib/prisma";

function usage(): never {
  console.error("Usage: bun run admin <grant|revoke> <email>\n       bun run admin list");
  process.exit(1);
}

const [command, email] = process.argv.slice(2);

if (command === "list") {
  const admins = await client.user.findMany({
    where: { role: "admin" },
    select: { email: true, name: true },
    orderBy: { email: "asc" },
  });
  if (admins.length === 0) console.log("No admins.");
  for (const admin of admins) console.log(`${admin.email}\t${admin.name}`);
  process.exit(0);
}

if ((command !== "grant" && command !== "revoke") || !email) usage();

// Emails are stored as the provider returned them; match without case.
const users = await client.user.findMany({
  where: { email: { equals: email, mode: "insensitive" } },
  select: { id: true, email: true, role: true },
});

if (users.length === 0) {
  console.error(`No user with email ${email}. They need to sign in once first.`);
  process.exit(1);
}
if (users.length > 1) {
  console.error(`${users.length} users match ${email} ignoring case; refusing to guess.`);
  process.exit(1);
}

const [user] = users;
const role = command === "grant" ? "admin" : "user";
if (user.role === role) {
  console.log(`${user.email} is already ${role}.`);
  process.exit(0);
}

await client.user.update({ where: { id: user.id }, data: { role } });
console.log(`${user.email}: ${user.role ?? "user"} → ${role}`);
process.exit(0);
