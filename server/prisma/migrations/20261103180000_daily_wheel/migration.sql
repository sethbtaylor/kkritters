-- AlterTable
ALTER TABLE "User" ADD COLUMN "lastWheelSpinAt" DATETIME;

-- CreateTable
CREATE TABLE "WheelSpin" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "prizeId" TEXT NOT NULL,
    "coins" INTEGER NOT NULL DEFAULT 0,
    "itemId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "spunAt" DATETIME NOT NULL,
    CONSTRAINT "WheelSpin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "WheelSpin_userId_spunAt_idx" ON "WheelSpin"("userId", "spunAt");

