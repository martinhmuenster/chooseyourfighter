// Feedback that is not about one beat of the log: the game as a whole, a page,
// a bug, an idea. The per-beat kind lives in battle-feedback.ts, where every
// comment is pinned to the referee's judgment for its turn; this one only
// records where it was sent from, so a comment written mid-battle can still
// be lined up with that battle's turns.
import { prisma } from "./db";
import type { Side } from "./battle-types";
import { MAX_COMMENT_LENGTH } from "./battle-feedback-shared";

export type GeneralFeedbackInput = {
  comment: string;
  page: string;
  battleId: string | null;
  side: Side | null;
};

export type GeneralFeedbackResult = { ok: true } | { ok: false; reason: "empty_comment" };

export async function addGeneralFeedback(input: GeneralFeedbackInput): Promise<GeneralFeedbackResult> {
  const comment = input.comment.trim().slice(0, MAX_COMMENT_LENGTH);
  if (!comment) return { ok: false, reason: "empty_comment" };
  // The battle id comes from the client, so it is only kept if it names a real
  // battle, and the turn is read from the battle rather than trusted.
  const battle = input.battleId
    ? await prisma.battle.findUnique({ where: { id: input.battleId }, select: { id: true, turnNumber: true } })
    : null;
  await prisma.generalFeedback.create({
    data: {
      comment,
      page: input.page.slice(0, 200) || "/",
      battleId: battle?.id ?? null,
      side: battle ? input.side : null,
      turnNumber: battle?.turnNumber ?? null,
    },
  });
  return { ok: true };
}

export async function listGeneralFeedback(limit = 100) {
  return prisma.generalFeedback.findMany({ orderBy: { id: "desc" }, take: limit });
}
