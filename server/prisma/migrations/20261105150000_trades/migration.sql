-- CreateTable
CREATE TABLE "Trade" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userAId" TEXT NOT NULL,
    "userBId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "version" INTEGER NOT NULL DEFAULT 0,
    "aCoins" INTEGER NOT NULL DEFAULT 0,
    "bCoins" INTEGER NOT NULL DEFAULT 0,
    "aConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "bConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "changedById" TEXT,
    "openKey" TEXT,
    "createdAt" DATETIME NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    "closedAt" DATETIME,
    CONSTRAINT "Trade_userAId_fkey" FOREIGN KEY ("userAId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Trade_userBId_fkey" FOREIGN KEY ("userBId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TradeItem" (
    "tradeId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    PRIMARY KEY ("tradeId", "ownerId", "itemId"),
    CONSTRAINT "TradeItem_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "Trade" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Trade_openKey_key" ON "Trade"("openKey");

-- CreateIndex
CREATE INDEX "Trade_userAId_status_idx" ON "Trade"("userAId", "status");

-- CreateIndex
CREATE INDEX "Trade_userBId_status_idx" ON "Trade"("userBId", "status");

