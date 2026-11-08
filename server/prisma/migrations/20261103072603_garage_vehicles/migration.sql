-- AlterTable
ALTER TABLE "User" ADD COLUMN "activeVehicleId" TEXT;

-- CreateTable
CREATE TABLE "UserVehicle" (
    "userId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "purchasedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("userId", "vehicleId"),
    CONSTRAINT "UserVehicle_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
