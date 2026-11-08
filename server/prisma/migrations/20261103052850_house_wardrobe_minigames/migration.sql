-- CreateTable
CREATE TABLE "PetEquipment" (
    "petId" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,

    PRIMARY KEY ("petId", "slot"),
    CONSTRAINT "PetEquipment_petId_fkey" FOREIGN KEY ("petId") REFERENCES "Pet" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Room" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "roomTypeId" TEXT NOT NULL,
    "wallpaperId" TEXT,
    "floorId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Room_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RoomPlacement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "roomId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "rotation" INTEGER NOT NULL,
    CONSTRAINT "RoomPlacement_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DailyCounter" (
    "userId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,

    PRIMARY KEY ("userId", "dayKey", "key"),
    CONSTRAINT "DailyCounter_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MinigameSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "seed" INTEGER NOT NULL,
    "payload" TEXT,
    "startedAt" DATETIME NOT NULL,
    "finishedAt" DATETIME,
    "score" INTEGER,
    "coinsAwarded" INTEGER,
    CONSTRAINT "MinigameSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Room_userId_roomTypeId_key" ON "Room"("userId", "roomTypeId");

-- CreateIndex
CREATE INDEX "RoomPlacement_roomId_idx" ON "RoomPlacement"("roomId");

-- CreateIndex
CREATE INDEX "MinigameSession_userId_gameId_idx" ON "MinigameSession"("userId", "gameId");

-- Species became real animals: move any existing pets to the closest match.
UPDATE "Pet" SET "speciesId" = CASE "speciesId"
  WHEN 'mossbun' THEN 'bunny'
  WHEN 'nimbit' THEN 'cat'
  WHEN 'snorkle' THEN 'penguin'
  WHEN 'pebblin' THEN 'panda'
  WHEN 'flutterpip' THEN 'fox'
  WHEN 'tuskle' THEN 'dog'
  ELSE "speciesId" END;

-- The palette became natural coat colors (plus a few fun ones).
UPDATE "Pet" SET "colorId" = CASE "colorId"
  WHEN 'sunny' THEN 'golden'
  WHEN 'cocoa' THEN 'chocolate'
  WHEN 'coral' THEN 'ginger'
  ELSE "colorId" END;
