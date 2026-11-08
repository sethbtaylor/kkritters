// Local-testing helpers. Only mounted when DEV_TOOLS=1 and NODE_ENV isn't production.
import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/middleware.ts';
import { prisma } from '../db.ts';
import { HOUR_MS } from '../lib/clock.ts';
import { parseBody } from '../lib/validate.ts';
import { makePetSick } from '../services/pets.ts';

export const devToolsEnabled = () =>
  process.env.DEV_TOOLS === '1' && process.env.NODE_ENV !== 'production';

const earlier = (date: Date | null, ms: number) => (date ? new Date(date.getTime() - ms) : null);

export function devRoutes() {
  const router = Router();
  router.use(requireAuth);

  /**
   * "Time travel" for the logged-in player only: shifts their pets' timestamps (and their last
   * wheel spin) back by N hours, so stats decay and cooldowns expire as if that much time had passed.
   */
  router.post('/advance-time', async (req, res) => {
    const { hours } = parseBody(z.object({ hours: z.number().min(0).max(24 * 30) }), req.body);
    const ms = hours * HOUR_MS;
    const ownerId = currentUser(req).id;
    const pets = await prisma.pet.findMany({ where: { ownerId } });
    const activities = await prisma.petActivity.findMany({ where: { pet: { ownerId } } });
    const { lastWheelSpinAt } = await prisma.user.findUniqueOrThrow({ where: { id: ownerId } });
    await prisma.$transaction([
      ...pets.map((pet) =>
        prisma.pet.update({
          where: { id: pet.id },
          data: {
            statsUpdatedAt: new Date(pet.statsUpdatedAt.getTime() - ms),
            lastPlayedAt: earlier(pet.lastPlayedAt, ms),
            lastRestedAt: earlier(pet.lastRestedAt, ms),
            sickSince: earlier(pet.sickSince, ms),
            // A whole day passed, so the daily sickness roll happens again.
            ...(hours >= 24 ? { sickCheckedDay: null } : {}),
          },
        }),
      ),
      ...activities.map((a) =>
        prisma.petActivity.update({
          where: { petId_key: { petId: a.petId, key: a.key } },
          data: { lastAt: new Date(a.lastAt.getTime() - ms) },
        }),
      ),
      prisma.user.update({ where: { id: ownerId }, data: { lastWheelSpinAt: earlier(lastWheelSpinAt, ms) } }),
    ]);
    res.json({ hours, petsAged: pets.length });
  });

  /** Makes one of your pets sick right now, to try the doctor. */
  router.post('/make-sick', async (req, res) => {
    const { petId } = parseBody(z.object({ petId: z.string() }), req.body);
    res.json({ pet: await makePetSick(currentUser(req).id, petId) });
  });

  return router;
}
