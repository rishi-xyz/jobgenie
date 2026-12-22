import "server-only";

import { client } from "@/lib/prisma";

/**
 * Creates a resume row for a user. The caller has already established who the
 * user is; this module is server-only and deliberately not a server action,
 * because a `"use server"` export taking a userId would let any client create
 * resumes for anyone.
 *
 * It does not revalidate. The createResume action does, after calling this;
 * the /resume page calls this directly during render, where Next 16 refuses
 * `revalidatePath` outright (it was a 500 for every user's first visit).
 */
export async function createResumeFor(userId: string, title?: string) {
  const count = await client.resume.count({ where: { userId } });

  return client.resume.create({
    data: {
      userId,
      title: title?.trim() || `Resume ${count + 1}`,
      content: "",
      // The first one is primary by necessity; later ones never steal it.
      isPrimary: count === 0,
    },
  });
}
