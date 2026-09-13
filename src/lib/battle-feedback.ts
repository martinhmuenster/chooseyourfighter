// Player feedback on the log, and the referee context that makes it readable.
//
// A comment on its own ("this is wrong") is nearly useless a week later: the
// prompt has changed, the battle is gone, and the numbers cannot be
// reconstructed. So every turn that consults the referee also writes down
// exactly what the model was asked and what it answered, and a comment pins
// itself to one beat of one batch. Read back together, a complaint becomes a
// replayable case rather than an anecdote.
import { createHash } from "node:crypto";
import { prisma } from "./db";
import { BATTLE_RESOLUTION_MODEL, BATTLE_RESOLUTION_SYSTEM_PROMPT } from "./llm/battle-config";
import type { TurnResolutionContext, TurnResolutionResult } from "./llm";
import type { Side, TurnEvent } from "./battle-types";
import { MAX_COMMENT_LENGTH } from "./battle-feedback-shared";

export { MAX_COMMENT_LENGTH };


// A short, stable fingerprint of the referee's system prompt. Editing the
// prompt changes it, which is what tells a later reader whether a complaint
// predates a fix.
export const REFEREE_PROMPT_HASH = createHash("sha256")
  .update(BATTLE_RESOLUTION_SYSTEM_PROMPT)
  .digest("hex")
  .slice(0, 12);

export type TurnContextRecord = {
  battleId: string;
  turnNumber: number;
  context: TurnResolutionContext;
  outcome: TurnResolutionResult | { failed: string };
};

// Written once per turn that actually asked the referee. The context is
// stored verbatim rather than as the rendered prompt: it carries each mover's
// capability, which is deliberately kept out of the prompt and so lives
// nowhere else, and it is the exact shape `probe-referee` replays.
export async function recordTurnContext(record: TurnContextRecord): Promise<void> {
  const data = {
    battleId: record.battleId,
    turnNumber: record.turnNumber,
    model: BATTLE_RESOLUTION_MODEL,
    promptHash: REFEREE_PROMPT_HASH,
    contextJson: JSON.stringify(record.context),
    outcomeJson: JSON.stringify(record.outcome),
  };
  // A turn resolves once, but a retried request must not blow up the turn it
  // is recording; the second write just refreshes the row.
  await prisma.battleTurnContext.upsert({
    where: { battleId_turnNumber: { battleId: record.battleId, turnNumber: record.turnNumber } },
    create: data,
    update: data,
  });
}

export type FeedbackInput = {
  battleId: string;
  batchId: number;
  beatIndex: number;
  side: Side | null;
  comment: string;
};

export type FeedbackResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "invalid_beat" | "empty_comment" | "already_commented" };

export async function addFeedback(input: FeedbackInput): Promise<FeedbackResult> {
  const comment = input.comment.trim().slice(0, MAX_COMMENT_LENGTH);
  if (!comment) return { ok: false, reason: "empty_comment" };

  const batch = await prisma.battleEventBatch.findUnique({ where: { id: input.batchId } });
  if (!batch || batch.battleId !== input.battleId) return { ok: false, reason: "not_found" };

  // The beat's text is copied in rather than referenced: the narrative code
  // composes it fresh from the engine's output, so the same beat can read
  // differently after a change and a comment would lose its subject.
  const events = JSON.parse(batch.eventsJson) as TurnEvent[];
  const beat = events[input.beatIndex];
  if (!beat) return { ok: false, reason: "invalid_beat" };

  try {
    await prisma.battleFeedback.create({
      data: {
        battleId: input.battleId,
        batchId: input.batchId,
        beatIndex: input.beatIndex,
        beatKind: beat.kind,
        beatText: beat.text,
        turnNumber: batch.turnNumber,
        side: input.side,
        comment,
      },
    });
  } catch {
    // The unique index on (batch, beat, side) is what enforces one comment per
    // beat per player; spectators have a null side and are not constrained.
    return { ok: false, reason: "already_commented" };
  }
  return { ok: true };
}

// Which beats this caller has already commented on, so the UI can mark them.
// Spectators share a null side and so are told about no one's comments.
export async function listOwnFeedback(battleId: string, side: Side | null): Promise<Record<number, number[]>> {
  if (!side) return {};
  const rows = await prisma.battleFeedback.findMany({
    where: { battleId, side },
    select: { batchId: true, beatIndex: true },
  });
  const byBatch: Record<number, number[]> = {};
  for (const row of rows) (byBatch[row.batchId] ??= []).push(row.beatIndex);
  return byBatch;
}

export type FeedbackWithContext = {
  id: number;
  battleId: string;
  turnNumber: number;
  side: string | null;
  beatKind: string;
  beatText: string;
  comment: string;
  createdAt: Date;
  model: string | null;
  promptHash: string | null;
  context: TurnResolutionContext | null;
  outcome: unknown;
};

// Every comment, newest first, joined to the referee context for its turn.
// This is the read side: what you actually sit down with.
export async function listFeedbackWithContext(limit = 100): Promise<FeedbackWithContext[]> {
  const rows = await prisma.battleFeedback.findMany({ orderBy: { id: "desc" }, take: limit });
  const contexts = await prisma.battleTurnContext.findMany({
    where: { OR: rows.map((r) => ({ battleId: r.battleId, turnNumber: r.turnNumber })) },
  });
  const key = (battleId: string, turnNumber: number) => `${battleId}:${turnNumber}`;
  const byTurn = new Map(contexts.map((c) => [key(c.battleId, c.turnNumber), c]));

  return rows.map((row) => {
    const ctx = byTurn.get(key(row.battleId, row.turnNumber));
    return {
      id: row.id,
      battleId: row.battleId,
      turnNumber: row.turnNumber,
      side: row.side,
      beatKind: row.beatKind,
      beatText: row.beatText,
      comment: row.comment,
      createdAt: row.createdAt,
      model: ctx?.model ?? null,
      promptHash: ctx?.promptHash ?? null,
      context: ctx ? (JSON.parse(ctx.contextJson) as TurnResolutionContext) : null,
      outcome: ctx ? JSON.parse(ctx.outcomeJson) : null,
    };
  });
}
