ALTER TABLE "User" ADD COLUMN "houseStyleId" TEXT NOT NULL DEFAULT 'cottage';

CREATE TABLE "UserHouseStyle" (
    "userId" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "boughtAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("userId", "styleId"),
    CONSTRAINT "UserHouseStyle_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
