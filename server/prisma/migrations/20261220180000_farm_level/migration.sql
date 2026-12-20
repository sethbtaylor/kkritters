-- The farm becomes a walkable level: land size, buildings and Puffhens.
ALTER TABLE "User" ADD COLUMN "farmLand" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "FarmBuilding" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FarmBuilding_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "FarmBuilding_userId_idx" ON "FarmBuilding"("userId");

CREATE TABLE "FarmAnimal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "since" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FarmAnimal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FarmAnimal_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "FarmBuilding" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "FarmAnimal_userId_idx" ON "FarmAnimal"("userId");
CREATE INDEX "FarmAnimal_buildingId_idx" ON "FarmAnimal"("buildingId");
