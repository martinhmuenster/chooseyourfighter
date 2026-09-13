// Loads .env only. The target DB is selected by the caller's environment:
//   npm run db:seed        → local dev.db (DATABASE_URL from .env)
//   npm run db:setup:mock  → mock.db (DATABASE_URL overridden by the script)
//
// Seeding makes NO LLM calls of any kind — not even the mock provider. Every
// stat, capability, move trait, and status trait comes from prisma/seed-data.ts,
// which holds real model output captured once. That keeps a reset free and
// deterministic, and means a fresh pool plays as well as a warmed-up one.
import "dotenv/config";

import { PrismaClient } from "@prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { SEED_FIGHTERS, SEED_STATUSES } from "./seed-data";
import { resolveDbConfig } from "../src/lib/db-config";
import { normalizeFighterName } from "../src/lib/fighter-service";
import { normalizeMoveText } from "../src/lib/move-service";
import { normalizeStatusName } from "../src/lib/battle-status";
import { sanitizeStatusEffects } from "../src/lib/status-effects";

const adapter = new PrismaLibSql(resolveDbConfig());
const prisma = new PrismaClient({ adapter });

async function main() {
  const target = process.env.DB_PROVIDER === "turso" ? "Turso" : "local";
  console.log(`Seeding ${SEED_FIGHTERS.length} draft pool fighters into ${target}...`);

  const seedNames = SEED_FIGHTERS.map((f) => normalizeFighterName(f.name));

  // Battles reference BattleFighter, which references both Fighter and the
  // statuses hanging off it, so unwind in dependency order.
  await prisma.battleLogEntry.deleteMany();
  await prisma.battleEventBatch.deleteMany();
  await prisma.battleFighterStatus.deleteMany();
  await prisma.battleFighter.deleteMany();
  await prisma.battle.deleteMany();
  await prisma.draftPoolEntry.deleteMany();
  await prisma.fighterMove.deleteMany({ where: { fighter: { normalizedName: { in: seedNames } } } });
  await prisma.fighter.deleteMany({ where: { normalizedName: { in: seedNames } } });

  // Statuses and Moves are global caches keyed by name, so upsert rather than
  // wipe: anything discovered during play that isn't in the seed set survives.
  for (const status of SEED_STATUSES) {
    const name = normalizeStatusName(status.name);
    const effects = sanitizeStatusEffects(status.effects);
    const row = await prisma.status.upsert({
      where: { name },
      create: { name, persistence: status.persistence, clearChance: status.clearChance, valence: status.valence },
      update: { persistence: status.persistence, clearChance: status.clearChance, valence: status.valence },
    });
    // Effects are replaced wholesale so a seed edit always wins over whatever
    // an earlier run (or the model) left behind.
    await prisma.statusEffect.deleteMany({ where: { statusId: row.id } });
    await prisma.statusEffect.createMany({
      data: effects.map((e) => ({ statusId: row.id, kind: e.kind, magnitude: e.magnitude })),
    });
  }

  for (const [index, seed] of SEED_FIGHTERS.entries()) {
    const fighter = await prisma.fighter.create({
      data: {
        name: seed.name,
        normalizedName: normalizeFighterName(seed.name),
        hp: seed.hp,
        speed: seed.speed,
        emoji: seed.emoji,
      },
    });
    await prisma.draftPoolEntry.create({ data: { fighterId: fighter.id, displayOrder: index } });

    for (const seedMove of seed.moves) {
      const normalizedText = normalizeMoveText(seedMove.text);
      const move = await prisma.move.upsert({
        where: { normalizedText },
        create: {
          text: seedMove.text,
          normalizedText,
          criticalHitRate: seedMove.criticalHitRate,
          goofiness: seedMove.goofiness,
        },
        update: { criticalHitRate: seedMove.criticalHitRate, goofiness: seedMove.goofiness },
      });
      await prisma.fighterMove.create({
        data: { fighterId: fighter.id, moveId: move.id, capability: seedMove.capability },
      });
    }
  }

  const moveCount = SEED_FIGHTERS.reduce((n, f) => n + f.moves.length, 0);
  console.log(
    `Done. ${SEED_FIGHTERS.length} fighters, ${moveCount} moves, ${SEED_STATUSES.length} statuses — no LLM calls made.`
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
