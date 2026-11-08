import type { ClothingSlot } from '@kk/shared';
import { prisma, type Db } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { homeOf } from './house.ts';
import { requireAvailable } from './inventory.ts';
import { toPetDTO, withOutfit } from './pets.ts';

async function ownPet(userId: string, petId: string) {
  const pet = await prisma.pet.findFirst({ where: { id: petId, ownerId: userId }, select: { id: true } });
  if (!pet) throw notFound("We couldn't find that pet.");
}

/** Pets change clothes at a closet, so one has to be placed in a room of the home you live in. */
export async function requireCloset(db: Db, userId: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { homeId: true } });
  const closetIds = getGameData().items.filter((i) => i.category === 'furniture' && i.closet).map((i) => i.id);
  const placed = await db.roomPlacement.findFirst({
    where: { itemId: { in: closetIds }, room: { userId, roomTypeId: { in: homeOf(user.homeId).roomTypeIds } } },
    select: { id: true },
  });
  if (!placed) throw badRequest('Put a closet in your home to change clothes. Nook & Nettle sells them!', 'no_closet');
}

/** Puts a clothing item on a pet, replacing whatever was in that slot. */
export async function wearItem(userId: string, petId: string, itemId: string) {
  const item = getGameData().itemsById.get(itemId);
  if (item?.category !== 'clothing') throw badRequest("That isn't something pets can wear.", 'wrong_item');
  await ownPet(userId, petId);

  return prisma.$transaction(async (tx) => {
    await requireCloset(tx, userId);
    // Whatever this pet wears in the slot now comes off, so it doesn't count against us.
    await requireAvailable(tx, userId, new Map([[item.id, 1]]), { petSlot: { petId, slot: item.slot } });
    await tx.petEquipment.upsert({
      where: { petId_slot: { petId, slot: item.slot } },
      create: { petId, slot: item.slot, itemId: item.id },
      update: { itemId: item.id },
    });
    return toPetDTO(await tx.pet.findUniqueOrThrow({ where: { id: petId }, include: withOutfit }));
  });
}

/** Taking clothes off never needs a closet, so a pet is never stuck in an outfit. */
export async function takeOff(userId: string, petId: string, slot: ClothingSlot) {
  await ownPet(userId, petId);
  await prisma.petEquipment.deleteMany({ where: { petId, slot } });
  return toPetDTO(await prisma.pet.findUniqueOrThrow({ where: { id: petId }, include: withOutfit }));
}
