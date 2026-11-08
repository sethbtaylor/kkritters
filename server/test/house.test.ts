import { describe, expect, it } from 'vitest';
import { layoutProblems, STARTER_HOME, type FurnitureItem, type RoomType } from '@kk/shared';
import { getGameData } from '../src/gameData.ts';
import { getHouse, saveRoom } from '../src/services/house.ts';
import { getOwnedQuantity, listInventory } from '../src/services/inventory.ts';
import { prisma } from '../src/db.ts';
import { createPlayer, giveItem } from './helpers.ts';

const furniture = (pred: (i: FurnitureItem) => boolean) =>
  getGameData().items.find((i): i is FurnitureItem => i.category === 'furniture' && pred(i))!;
const floorItem = () => furniture((i) => i.placement === 'floor' && i.footprint.w === 2 && i.footprint.h === 1);
const smallFloor = () => furniture((i) => i.placement === 'floor' && i.footprint.w === 1 && i.footprint.h === 1);
const wallItem = () => furniture((i) => i.placement === 'wall');
const rug = () => furniture((i) => i.placement === 'rug');
const decor = (surface: 'wall' | 'floor') =>
  getGameData().items.find((i) => i.category === 'decor' && i.surface === surface)!;
const starterRooms = () => getGameData().homesById.get(STARTER_HOME)!.roomTypeIds;

async function playerWithRoom() {
  const player = await createPlayer();
  const house = await getHouse(player.id);
  return { player, room: house.rooms[0]! };
}

describe('layout geometry (shared with the editor)', () => {
  const room: RoomType = { id: 'test', name: 'Test', description: '', cols: 6, floorRows: 4, wallRows: 3 };
  const get = (id: string) => getGameData().itemsById.get(id);

  it('accepts furniture that fits and rejects out-of-bounds placements', () => {
    const bed = floorItem();
    expect(layoutProblems([{ itemId: bed.id, x: 4, y: 3, rotation: 0 }], room, get)).toEqual([]);
    expect(layoutProblems([{ itemId: bed.id, x: 5, y: 0, rotation: 0 }], room, get)).toHaveLength(1);
  });

  it('swaps width and depth when an item is turned sideways', () => {
    const bed = floorItem(); // 2x1
    expect(layoutProblems([{ itemId: bed.id, x: 5, y: 0, rotation: 90 }], room, get)).toEqual([]);
    expect(layoutProblems([{ itemId: bed.id, x: 5, y: 3, rotation: 90 }], room, get)).toHaveLength(1);
  });

  it('detects overlaps, but lets furniture stand on rugs and keeps the wall separate', () => {
    const a = floorItem();
    const r = rug();
    const w = wallItem();
    expect(
      layoutProblems(
        [
          { itemId: a.id, x: 0, y: 0, rotation: 0 },
          { itemId: a.id, x: 1, y: 0, rotation: 0 },
        ],
        room,
        get,
      ),
    ).toHaveLength(1);
    expect(
      layoutProblems(
        [
          { itemId: r.id, x: 0, y: 0, rotation: 0 },
          { itemId: a.id, x: 0, y: 0, rotation: 0 },
          { itemId: w.id, x: 0, y: 0, rotation: 0 },
        ],
        room,
        get,
      ),
    ).toEqual([]);
  });

  it('rejects things that are not furniture and odd rotations', () => {
    const food = getGameData().items.find((i) => i.category === 'food')!;
    expect(layoutProblems([{ itemId: food.id, x: 0, y: 0, rotation: 0 }], room, get)).toHaveLength(1);
    expect(layoutProblems([{ itemId: smallFloor().id, x: 0, y: 0, rotation: 45 }], room, get)).toHaveLength(1);
  });
});

describe('house', () => {
  it("starts every player in the apartment, with that home's rooms in order", async () => {
    const player = await createPlayer();
    const house = await getHouse(player.id);
    expect(house.homeId).toBe(STARTER_HOME);
    expect(house.ownedHomes).toEqual([STARTER_HOME]);
    expect(house.rooms.map((r) => r.roomTypeId)).toEqual(starterRooms());
    // Loading again doesn't add more.
    expect((await getHouse(player.id)).rooms).toHaveLength(starterRooms().length);
  });

  it('saves a layout with decor and marks those items as in use', async () => {
    const { player, room } = await playerWithRoom();
    const item = floorItem();
    const wall = decor('wall');
    const ownedBefore = await getOwnedQuantity(prisma, player.id, item.id);
    await giveItem(player.id, item.id, 2);
    await giveItem(player.id, wall.id);

    const saved = await saveRoom(player.id, room.id, {
      wallpaperId: wall.id,
      floorId: null,
      placements: [
        { itemId: item.id, x: 0, y: 0, rotation: 0 },
        { itemId: item.id, x: 0, y: 1, rotation: 0 },
      ],
    });
    expect(saved.placements).toHaveLength(2);
    expect(saved.wallpaperId).toBe(wall.id);

    const inv = await listInventory(prisma, player.id);
    expect(inv.find((e) => e.itemId === item.id)).toMatchObject({ quantity: ownedBefore + 2, inUse: 2 });
    expect(inv.find((e) => e.itemId === wall.id)).toMatchObject({ quantity: 1, inUse: 1 });
  });

  it("won't place more copies than the player owns, counting every room", async () => {
    const { player, room } = await playerWithRoom();
    const item = smallFloor();
    await giveItem(player.id, item.id, 1);
    await expect(
      saveRoom(player.id, room.id, {
        wallpaperId: null,
        floorId: null,
        placements: [
          { itemId: item.id, x: 0, y: 0, rotation: 0 },
          { itemId: item.id, x: 2, y: 0, rotation: 0 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'item_not_available' });

    // Put the one copy in the first room, then try to also use it in a second room.
    await saveRoom(player.id, room.id, { wallpaperId: null, floorId: null, placements: [{ itemId: item.id, x: 0, y: 0, rotation: 0 }] });
    const second = (await getHouse(player.id)).rooms[1]!;
    await expect(
      saveRoom(player.id, second.id, { wallpaperId: null, floorId: null, placements: [{ itemId: item.id, x: 0, y: 0, rotation: 0 }] }),
    ).rejects.toMatchObject({ code: 'item_not_available' });

    // Re-saving the SAME room with the same item is fine (its old layout is being replaced).
    await expect(
      saveRoom(player.id, room.id, { wallpaperId: null, floorId: null, placements: [{ itemId: item.id, x: 3, y: 2, rotation: 0 }] }),
    ).resolves.toBeTruthy();
  });

  it('rejects bad geometry, the wrong decor type and other players\' rooms', async () => {
    const { player, room } = await playerWithRoom();
    const item = floorItem();
    await giveItem(player.id, item.id, 2);
    await expect(
      saveRoom(player.id, room.id, {
        wallpaperId: null,
        floorId: null,
        placements: [
          { itemId: item.id, x: 0, y: 0, rotation: 0 },
          { itemId: item.id, x: 1, y: 0, rotation: 0 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'bad_layout' });

    const floor = decor('floor');
    await giveItem(player.id, floor.id);
    await expect(
      saveRoom(player.id, room.id, { wallpaperId: floor.id, floorId: null, placements: [] }),
    ).rejects.toMatchObject({ code: 'wrong_item' });

    const stranger = await createPlayer();
    await expect(
      saveRoom(stranger.id, room.id, { wallpaperId: null, floorId: null, placements: [] }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
