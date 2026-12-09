-- CreateTable
CREATE TABLE "RoomDoorSpot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "roomId" TEXT NOT NULL,
    "toRoomTypeId" TEXT NOT NULL,
    "pos" INTEGER NOT NULL,
    CONSTRAINT "RoomDoorSpot_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "RoomDoorSpot_roomId_toRoomTypeId_key" ON "RoomDoorSpot"("roomId", "toRoomTypeId");
