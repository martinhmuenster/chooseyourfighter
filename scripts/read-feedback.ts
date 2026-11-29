// Prints general feedback (not tied to a beat) and then every per-beat comment
// newest first, each with the referee's input and
// answer for that turn. This is the read side of the feedback loop: a comment
// alone is an anecdote, a comment next to the judgment that caused it is a
// case you can act on — and, since the context is stored in the exact shape
// `probe-referee` takes, replay.
//
//   npx ts-node --compiler-options '{"module":"CommonJS"}' scripts/read-feedback.ts [limit]
import { listFeedbackWithContext } from "../src/lib/battle-feedback";
import { listGeneralFeedback } from "../src/lib/general-feedback";
import { describeEffects } from "../src/lib/status-effects";
import type { TurnResolutionContext, TurnResolutionSide } from "../src/lib/llm";

function describeSide(label: "A" | "B", side: TurnResolutionSide): string {
  const conditions = side.fighter.statuses.length
    ? side.fighter.statuses
        .map((s) => {
          const left = s.turnsRemaining === null ? "lingering" : `${s.turnsRemaining} left`;
          const fx = describeEffects(s.effects);
          return `${s.name} (${fx ? `${left}; ${fx}` : left})`;
        })
        .join(", ")
    : "none";
  const action = side.action ? `"${side.action.moveText}" (capability ${side.action.capability})` : "no action";
  return `    ${label}: ${side.fighter.name} — ${action}\n       conditions: ${conditions}`;
}

function describeContext(context: TurnResolutionContext): string {
  const field = context.environment
    ? `${context.environment.name} (${context.environment.turnsRemaining} left)`
    : "clear";
  return [
    `    first mover: ${context.firstMover}, field: ${field}`,
    describeSide("A", context.sideA),
    describeSide("B", context.sideB),
  ].join("\n");
}

async function main() {
  const limit = Number(process.argv[2]) || 100;
  const [general, rows] = await Promise.all([listGeneralFeedback(limit), listFeedbackWithContext(limit)]);
  if (rows.length === 0 && general.length === 0) {
    console.log("No feedback yet.");
    return;
  }

  if (general.length) console.log("General feedback:");
  for (const row of general) {
    const where = row.battleId
      ? `battle ${row.battleId}, turn ${row.turnNumber}, ${row.side ? `side ${row.side}` : "a spectator"}`
      : row.page;
    console.log(`\n  g${row.id}  ${row.createdAt.toISOString().slice(0, 16).replace("T", " ")}  ${where}`);
    console.log(`  says  "${row.comment}"`);
  }
  if (general.length) console.log(`\n${general.length} general comment${general.length === 1 ? "" : "s"}.`);
  if (rows.length) console.log(general.length ? "\nOn the log:" : "On the log:");

  for (const row of rows) {
    const who = row.side ? `side ${row.side}` : "a spectator";
    console.log(`\n#${row.id}  ${row.createdAt.toISOString().slice(0, 16).replace("T", " ")}  ${who}`);
    console.log(`  battle ${row.battleId}, turn ${row.turnNumber}`);
    console.log(`  beat  [${row.beatKind}] ${row.beatText}`);
    console.log(`  says  "${row.comment}"`);
    if (!row.context) {
      console.log("  (no referee context for this turn — a switch, or a turn nobody could act in)");
      continue;
    }
    console.log(`  asked ${row.model} @ prompt ${row.promptHash}`);
    console.log(describeContext(row.context));
    console.log(`  answered ${JSON.stringify(row.outcome)}`);
  }
  if (rows.length) console.log(`\n${rows.length} comment${rows.length === 1 ? "" : "s"} on the log.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    const { prisma } = await import("../src/lib/db");
    await prisma.$disconnect();
  });
