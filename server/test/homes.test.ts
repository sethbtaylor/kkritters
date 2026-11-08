import { STARTER_HOME } from '@kk/shared';
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { buyHome, moveHome } from '../src/services/homes.ts';
import { getHouse, saveRoom } from '../src/services/house.ts';
import { listInventory } from '../src/services/inventory.ts';
import { createPlayer, getCoins, giveItem, ledgerTotal, patchGameData, setCoins } from './helpers.ts';

const paidHome = () => getGameData().homes.find((h) => h.price > 0)!;
const roomsOf = (homeId: string) => getGameData().homesById.get(homeId)!.roomTypeIds;
const SOFA = 'furniture.comfy_sofa';

describe('homes', () => {
  it('charges the JSON price, records it in the ledger, and moves the player in', async () => {
    const player = await createPlayer();
    const home = paidHome();
    await setCoins(player.id, home.price + 100);
    const ledgerBefore = await ledgerTotal(player.id);

    const result = await buyHome(player.id, home.id);

    expect(result).toMatchObject({ homeId: home.id, coins: 100 });
    expect(result.ownedHomes).toEqual(expect.arrayContaining([STARTER_HOME, home.id]));
    expect(await getCoins(player.id)).toBe(100);
    expect((await ledgerTotal(player.id)) - ledgerBefore).toBe(-home.price);
    const house = await getHouse(player.id);
    expect(house.homeId).toBe(home.id);
    expect(house.rooms.map((r) => r.roomTypeId)).toEqual(roomsOf(home.id));
  });

  it("won't sell a home twice, or one the player can't afford, or the free apartment", async () => {
    const player = await createPlayer();
    const home = paidHome();
    await setCoins(player.id, home.price - 1);
    await expect(buyHome(player.id, home.id)).rejects.toMatchObject({ code: 'insufficient_funds' });
    expect(await getCoins(player.id)).toBe(home.price - 1);
    expect((await getHouse(player.id)).homeId).toBe(STARTER_HOME);

    await setCoins(player.id, home.price * 2);
    await buyHome(player.id, home.id);
    await expect(buyHome(player.id, home.id)).rejects.toMatchObject({ code: 'already_owned' });
    expect(await getCoins(player.id)).toBe(home.price);
    await expect(buyHome(player.id, STARTER_HOME)).rejects.toMatchObject({ code: 'already_owned' });
    await expect(buyHome(player.id, 'castle')).rejects.toMatchObject({ status: 404 });
  });

  it('packs every placed thing back into the bag when moving', async () => {
    const player = await createPlayer();
    const wall = getGameData().items.find((i) => i.category === 'decor' && i.surface === 'wall')!;
    await giveItem(player.id, SOFA);
    await giveItem(player.id, wall.id);
    const room = (await getHouse(player.id)).rooms[0]!;
    await saveRoom(player.id, room.id, { wallpaperId: wall.id, floorId: null, placements: [{ itemId: SOFA, x: 0, y: 0, rotation: 0 }] });
    expect((await listInventory(prisma, player.id)).find((e) => e.itemId === SOFA)?.inUse).toBe(1);

    const home = paidHome();
    await setCoins(player.id, home.price);
    await buyHome(player.id, home.id);

    const inv = await listInventory(prisma, player.id);
    expect(inv.find((e) => e.itemId === SOFA)).toMatchObject({ quantity: 1, inUse: 0 });
    expect(inv.find((e) => e.itemId === wall.id)).toMatchObject({ quantity: 1, inUse: 0 });
    const house = await getHouse(player.id);
    expect(house.rooms.every((r) => r.placements.length === 0 && r.wallpaperId === null)).toBe(true);
    // The old room is gone, so it can't be saved into any more.
    await expect(saveRoom(player.id, room.id, { wallpaperId: null, floorId: null, placements: [] })).rejects.toMatchObject({ status: 404 });
  });

  it('moves between owned homes for free, and only into owned ones', async () => {
    const player = await createPlayer();
    const home = paidHome();
    await expect(moveHome(player.id, home.id)).rejects.toMatchObject({ code: 'home_not_owned' });
    await expect(moveHome(player.id, STARTER_HOME)).rejects.toMatchObject({ code: 'already_home' });

    await setCoins(player.id, home.price + 50);
    await buyHome(player.id, home.id);
    const back = await moveHome(player.id, STARTER_HOME);
    expect(back).toMatchObject({ homeId: STARTER_HOME, coins: 50 });
    expect((await getHouse(player.id)).rooms.map((r) => r.roomTypeId)).toEqual(roomsOf(STARTER_HOME));
    expect((await moveHome(player.id, home.id)).homeId).toBe(home.id);
    expect(await getCoins(player.id)).toBe(50);
    await expect(moveHome(player.id, 'castle')).rejects.toMatchObject({ status: 404 });
  });

  it('only lets players decorate rooms of the home they live in', async () => {
    const player = await createPlayer();
    // A leftover room from a home they don't live in (e.g. homes.json changed).
    const stray = await prisma.room.create({ data: { userId: player.id, roomTypeId: 'sunroom' } });
    await expect(saveRoom(player.id, stray.id, { wallpaperId: null, floorId: null, placements: [] })).rejects.toMatchObject({ status: 404 });
    expect((await getHouse(player.id)).rooms.map((r) => r.roomTypeId)).not.toContain('sunroom');
  });

  it('falls back to the apartment if the home was removed from homes.json', async () => {
    const player = await createPlayer();
    await prisma.user.update({ where: { id: player.id }, data: { homeId: 'gone' } });
    expect((await getHouse(player.id)).homeId).toBe(STARTER_HOME);
    patchGameData((d) => d.homes.push({ id: 'freebie', name: 'Freebie', description: '', price: 0, art: 'town-house', streetWidth: 300, rooms: [{ roomTypeId: 'kitchen', x: 0, y: 0, w: 2, h: 2 }], roomTypeIds: ['kitchen'] }));
    expect((await getHouse(player.id)).ownedHomes).toContain('freebie');
  });
});
