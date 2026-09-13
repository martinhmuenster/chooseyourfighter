-- CreateTable
CREATE TABLE "Fighter" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "hp" INTEGER NOT NULL,
    "speed" INTEGER NOT NULL,
    "emoji" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DraftPoolEntry" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "fighterId" INTEGER NOT NULL,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DraftPoolEntry_fighterId_fkey" FOREIGN KEY ("fighterId") REFERENCES "Fighter" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Move" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "text" TEXT NOT NULL,
    "normalizedText" TEXT NOT NULL,
    "criticalHitRate" INTEGER NOT NULL DEFAULT 10,
    "goofiness" INTEGER NOT NULL DEFAULT 40,
    "reasoning" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "FighterMove" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "fighterId" INTEGER NOT NULL,
    "moveId" INTEGER NOT NULL,
    "capability" INTEGER NOT NULL,
    "reasoning" TEXT,
    "lastUsedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FighterMove_fighterId_fkey" FOREIGN KEY ("fighterId") REFERENCES "Fighter" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "FighterMove_moveId_fkey" FOREIGN KEY ("moveId") REFERENCES "Move" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Battle" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "activeSlotA" INTEGER NOT NULL DEFAULT 0,
    "activeSlotB" INTEGER NOT NULL DEFAULT 0,
    "turnNumber" INTEGER NOT NULL DEFAULT 0,
    "goofyMode" BOOLEAN NOT NULL DEFAULT false,
    "controllerA" TEXT NOT NULL DEFAULT 'human',
    "controllerB" TEXT NOT NULL DEFAULT 'ai',
    "nameA" TEXT NOT NULL DEFAULT 'Player 1',
    "nameB" TEXT NOT NULL DEFAULT 'AI',
    "tokenA" TEXT,
    "tokenB" TEXT,
    "pendingActionA" TEXT,
    "pendingActionB" TEXT,
    "resolvingSince" DATETIME,
    "arena" TEXT NOT NULL DEFAULT 'grassland',
    "environment" TEXT,
    "environmentTurnsRemaining" INTEGER NOT NULL DEFAULT 0,
    "environmentActiveFromTurn" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "BattleFighter" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "battleId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "fighterId" INTEGER NOT NULL,
    "currentHp" INTEGER NOT NULL,
    "maxHp" INTEGER NOT NULL,
    "fainted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BattleFighter_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "Battle" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BattleFighter_fighterId_fkey" FOREIGN KEY ("fighterId") REFERENCES "Fighter" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Status" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "persistence" TEXT NOT NULL DEFAULT 'timed',
    "clearChance" INTEGER NOT NULL DEFAULT 0,
    "valence" TEXT NOT NULL DEFAULT 'bane',
    "reasoning" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "StatusEffect" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "statusId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "magnitude" INTEGER NOT NULL,
    CONSTRAINT "StatusEffect_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "Status" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BattleFighterStatus" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "battleFighterId" INTEGER NOT NULL,
    "statusId" INTEGER NOT NULL,
    "turnsRemaining" INTEGER NOT NULL,
    "activeFromTurn" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BattleFighterStatus_battleFighterId_fkey" FOREIGN KEY ("battleFighterId") REFERENCES "BattleFighter" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BattleFighterStatus_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "Status" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BattleLogEntry" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "battleId" TEXT NOT NULL,
    "turnNumber" INTEGER NOT NULL,
    "actorBattleFighterId" INTEGER NOT NULL,
    "actionType" TEXT NOT NULL,
    "actionText" TEXT NOT NULL,
    "targetBattleFighterId" INTEGER,
    "damageDealt" INTEGER,
    "effectiveness" INTEGER,
    "narrative" TEXT NOT NULL,
    "effectsJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BattleLogEntry_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "Battle" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BattleLogEntry_actorBattleFighterId_fkey" FOREIGN KEY ("actorBattleFighterId") REFERENCES "BattleFighter" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BattleLogEntry_targetBattleFighterId_fkey" FOREIGN KEY ("targetBattleFighterId") REFERENCES "BattleFighter" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BattleEventBatch" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "battleId" TEXT NOT NULL,
    "turnNumber" INTEGER NOT NULL,
    "eventsJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BattleEventBatch_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "Battle" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Fighter_normalizedName_key" ON "Fighter"("normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "DraftPoolEntry_fighterId_key" ON "DraftPoolEntry"("fighterId");

-- CreateIndex
CREATE UNIQUE INDEX "Move_normalizedText_key" ON "Move"("normalizedText");

-- CreateIndex
CREATE UNIQUE INDEX "FighterMove_fighterId_moveId_key" ON "FighterMove"("fighterId", "moveId");

-- CreateIndex
CREATE UNIQUE INDEX "Battle_tokenA_key" ON "Battle"("tokenA");

-- CreateIndex
CREATE UNIQUE INDEX "Battle_tokenB_key" ON "Battle"("tokenB");

-- CreateIndex
CREATE UNIQUE INDEX "BattleFighter_battleId_side_slot_key" ON "BattleFighter"("battleId", "side", "slot");

-- CreateIndex
CREATE UNIQUE INDEX "Status_name_key" ON "Status"("name");

-- CreateIndex
CREATE UNIQUE INDEX "StatusEffect_statusId_kind_key" ON "StatusEffect"("statusId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "BattleFighterStatus_battleFighterId_statusId_key" ON "BattleFighterStatus"("battleFighterId", "statusId");

-- CreateIndex
CREATE INDEX "BattleEventBatch_battleId_id_idx" ON "BattleEventBatch"("battleId", "id");

