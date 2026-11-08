// The garage: buy rides with Plinks and pick one to show off in the park.
// Prices live in data/vehicles.json.
import type { GarageDTO } from '@kk/shared';
import { prisma, type Db } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { debit } from './wallet.ts';

async function garageOf(db: Db, userId: string): Promise<GarageDTO> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { vehicles: true } });
  const { vehiclesById } = getGameData();
  return {
    // Hide anything removed from the data file, rather than showing a broken card.
    vehicles: user.vehicles.map((v) => v.vehicleId).filter((id) => vehiclesById.has(id)),
    activeVehicle: user.activeVehicleId && vehiclesById.has(user.activeVehicleId) ? user.activeVehicleId : null,
    coins: user.coins,
  };
}

export function getGarage(userId: string) {
  return garageOf(prisma, userId);
}

export async function buyVehicle(userId: string, vehicleId: string): Promise<GarageDTO> {
  const vehicle = getGameData().vehiclesById.get(vehicleId);
  if (!vehicle || vehicle.retired) throw notFound("That ride isn't for sale.", 'not_for_sale');

  return prisma.$transaction(async (tx) => {
    const owned = await tx.userVehicle.findUnique({ where: { userId_vehicleId: { userId, vehicleId } } });
    if (owned) throw conflict('You already own this ride.', 'already_owned');
    if (vehicle.price > 0) await debit(tx, userId, vehicle.price, 'garage:buy', vehicle.id);
    await tx.userVehicle.create({ data: { userId, vehicleId } });
    // A first ride is picked automatically, so it shows up in the park right away.
    await tx.user.updateMany({ where: { id: userId, activeVehicleId: null }, data: { activeVehicleId: vehicleId } });
    return garageOf(tx, userId);
  });
}

/** Picks the ride shown in the park; null parks it. */
export async function chooseVehicle(userId: string, vehicleId: string | null): Promise<GarageDTO> {
  if (vehicleId !== null) {
    if (!getGameData().vehiclesById.has(vehicleId)) throw badRequest("That ride doesn't exist.", 'invalid_vehicle');
    const owned = await prisma.userVehicle.findUnique({ where: { userId_vehicleId: { userId, vehicleId } } });
    if (!owned) throw badRequest("You don't own that ride yet.", 'vehicle_not_owned');
  }
  await prisma.user.update({ where: { id: userId }, data: { activeVehicleId: vehicleId } });
  return garageOf(prisma, userId);
}
