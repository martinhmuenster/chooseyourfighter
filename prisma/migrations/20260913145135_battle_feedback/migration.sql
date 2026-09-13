-- CreateTable
CREATE TABLE "BattleTurnContext" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "battleId" TEXT NOT NULL,
    "turnNumber" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "promptHash" TEXT NOT NULL,
    "contextJson" TEXT NOT NULL,
    "outcomeJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BattleTurnContext_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "Battle" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BattleFeedback" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "battleId" TEXT NOT NULL,
    "batchId" INTEGER NOT NULL,
    "beatIndex" INTEGER NOT NULL,
    "beatKind" TEXT NOT NULL,
    "beatText" TEXT NOT NULL,
    "turnNumber" INTEGER NOT NULL,
    "side" TEXT,
    "comment" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BattleFeedback_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "Battle" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "BattleFeedback_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "BattleEventBatch" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "BattleTurnContext_battleId_turnNumber_key" ON "BattleTurnContext"("battleId", "turnNumber");

-- CreateIndex
CREATE INDEX "BattleFeedback_battleId_id_idx" ON "BattleFeedback"("battleId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BattleFeedback_batchId_beatIndex_side_key" ON "BattleFeedback"("batchId", "beatIndex", "side");

