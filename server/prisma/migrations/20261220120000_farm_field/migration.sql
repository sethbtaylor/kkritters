-- Farm field: a plot with rows you till, plant, water hourly and harvest.
ALTER TABLE "User" ADD COLUMN "farmRows" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "FarmFieldRow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "slot" INTEGER NOT NULL,
    "seedId" TEXT,
    "growthMs" INTEGER NOT NULL DEFAULT 0,
    "settledAt" DATETIME,
    "wetUntil" DATETIME,
    "plantedAt" DATETIME,
    CONSTRAINT "FarmFieldRow_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "FarmFieldRow_userId_slot_key" ON "FarmFieldRow"("userId", "slot");
