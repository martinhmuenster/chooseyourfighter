-- CreateTable
CREATE TABLE "GeneralFeedback" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "comment" TEXT NOT NULL,
    "page" TEXT NOT NULL,
    "battleId" TEXT,
    "side" TEXT,
    "turnNumber" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "GeneralFeedback_createdAt_idx" ON "GeneralFeedback"("createdAt");
