import { describe, expect, it } from 'vitest';
import { getGameData } from '../src/gameData.ts';
import { buyVehicle, chooseVehicle, getGarage } from '../src/services/vehicles.ts';
import { createPlayer, getCoins, ledgerTotal, patchGameData, setCoins } from './helpers.ts';

const cheapest = () => [...getGameData().vehicles].sort((a, b) => a.price - b.price)[0]!;
const other = () => [...getGameData().vehicles].sort((a, b) => a.price - b.price)[1]!;

describe('garage', () => {
  it('charges the price from vehicles.json, records it in the ledger, and picks a first ride', async () => {
    const player = await createPlayer();
    const ride = cheapest();
    await setCoins(player.id, ride.price + 5);
    const before = await ledgerTotal(player.id);

    const garage = await buyVehicle(player.id, ride.id);

    expect(garage).toMatchObject({ vehicles: [ride.id], activeVehicle: ride.id, coins: 5 });
    expect(await getCoins(player.id)).toBe(5);
    expect(await ledgerTotal(player.id)).toBe(before - ride.price);
  });

  it('refuses rides you cannot afford, already own, or that are retired or unknown', async () => {
    const player = await createPlayer();
    const ride = cheapest();
    await setCoins(player.id, ride.price - 1);
    await expect(buyVehicle(player.id, ride.id)).rejects.toMatchObject({ code: 'insufficient_funds' });
    expect((await getGarage(player.id)).vehicles).toEqual([]);

    await setCoins(player.id, ride.price * 3);
    await buyVehicle(player.id, ride.id);
    await expect(buyVehicle(player.id, ride.id)).rejects.toMatchObject({ code: 'already_owned' });
    await expect(buyVehicle(player.id, 'rocket-ship')).rejects.toMatchObject({ code: 'not_for_sale' });

    const retiredId = other().id;
    patchGameData((data) => {
      data.vehicles.find((x) => x.id === retiredId)!.retired = true;
    });
    await expect(buyVehicle(player.id, retiredId)).rejects.toMatchObject({ code: 'not_for_sale' });
  });

  it('only lets you ride vehicles you own, and can park the ride', async () => {
    const player = await createPlayer();
    await setCoins(player.id, 10_000);
    await expect(chooseVehicle(player.id, cheapest().id)).rejects.toMatchObject({ code: 'vehicle_not_owned' });
    await expect(chooseVehicle(player.id, 'rocket-ship')).rejects.toMatchObject({ code: 'invalid_vehicle' });

    await buyVehicle(player.id, cheapest().id);
    await buyVehicle(player.id, other().id);
    expect((await getGarage(player.id)).activeVehicle).toBe(cheapest().id);
    expect((await chooseVehicle(player.id, other().id)).activeVehicle).toBe(other().id);
    expect((await chooseVehicle(player.id, null)).activeVehicle).toBeNull();
  });

  it('lets only one of two simultaneous purchases through', async () => {
    const player = await createPlayer();
    const ride = cheapest();
    await setCoins(player.id, ride.price * 2);
    const results = await Promise.allSettled([buyVehicle(player.id, ride.id), buyVehicle(player.id, ride.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await getCoins(player.id)).toBe(ride.price);
  });
});
