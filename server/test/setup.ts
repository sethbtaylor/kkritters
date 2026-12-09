import { afterAll, beforeEach } from 'vitest';
import { prisma } from '../src/db.ts';
import { loadGameData, setGameData } from '../src/gameData.ts';
import { clock } from '../src/lib/clock.ts';

beforeEach(async () => {
  clock.reset();
  const data = loadGameData();
  // Pets never get sick by chance in tests, so time-travel tests stay predictable.
  // doctor.test.ts turns it back on where it needs to.
  data.health.sickness.dailyChance = 0;
  data.health.sickness.lowHealthChance = 0;
  // No daily challenges are active by default, so a test that happens to finish a few rounds
  // or a job shift for one player doesn't incidentally trigger a bonus. challenges.test.ts
  // sets its own pool via patchGameData where it needs one.
  data.challenges = [];
  setGameData(data);
  // Children before parents so foreign keys are happy.
  await prisma.$transaction([
    prisma.wheelSpin.deleteMany(),
    prisma.gift.deleteMany(),
    prisma.mailMessage.deleteMany(),
    prisma.friendship.deleteMany(),
    prisma.userVehicle.deleteMany(),
    prisma.minigameSession.deleteMany(),
    prisma.dailyCounter.deleteMany(),
    prisma.roomPlacement.deleteMany(),
    prisma.room.deleteMany(),
    prisma.petEquipment.deleteMany(),
    prisma.petActivity.deleteMany(),
    prisma.coinLedger.deleteMany(),
    prisma.inventoryItem.deleteMany(),
    prisma.pet.deleteMany(),
    prisma.session.deleteMany(),
    prisma.user.deleteMany(),
    prisma.inviteCode.deleteMany(),
  ]);
});

afterAll(async () => {
  await prisma.$disconnect();
});
