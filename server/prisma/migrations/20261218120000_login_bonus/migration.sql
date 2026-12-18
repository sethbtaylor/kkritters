-- Daily login bonus streak and the yearly birthday bonus.
ALTER TABLE "User" ADD COLUMN "loginBonusDay" TEXT;
ALTER TABLE "User" ADD COLUMN "loginStreak" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "birthMonth" INTEGER;
ALTER TABLE "User" ADD COLUMN "birthDay" INTEGER;
ALTER TABLE "User" ADD COLUMN "birthdayPaidYear" INTEGER;
