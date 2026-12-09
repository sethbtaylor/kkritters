import { doorLinksOf, doorWallLength, resolveDoorSpots } from '@kk/shared';
import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { getHouse, saveRoom } from '../src/services/house.ts';
import { createPlayer } from './helpers.ts';

const empty = { wallpaperId: null, floorId: null, placements: [] };

/** A ranch owner, and a room of theirs with doors (the one with the most doors). */
async function setup() {
  const { homesById, roomsById } = getGameData();
  const ranch = homesById.get('ranch')!;
  const links = doorLinksOf(ranch);
  const [roomTypeId, roomLinks] = Object.entries(links).sort((a, b) => b[1].length - a[1].length)[0]!;
  const type = roomsById.get(roomTypeId)!;
  const player = await createPlayer();
  await prisma.user.update({ where: { id: player.id }, data: { homeId: 'ranch' } });
  const room = await prisma.room.create({ data: { userId: player.id, roomTypeId } });
  return { player, room, type, links: roomLinks };
}

describe('door spots', () => {
  it('saves where each door sits, and keeps it when a save leaves doors out', async () => {
    const { player, room, type, links } = await setup();
    const door = links[0]!;
    const pos = doorWallLength(door.side, type) - 1;

    const saved = await saveRoom(player.id, room.id, { ...empty, doors: { [door.toRoomTypeId]: pos } });
    expect(saved.doors).toEqual({ [door.toRoomTypeId]: pos });

    await saveRoom(player.id, room.id, empty);
    const house = await getHouse(player.id);
    expect(house.rooms.find((r) => r.id === room.id)?.doors).toEqual({ [door.toRoomTypeId]: pos });
  });

  it('refuses doors that lead nowhere, are off the wall, or share a spot', async () => {
    const { player, room, type, links } = await setup();
    const door = links[0]!;
    await expect(saveRoom(player.id, room.id, { ...empty, doors: { nowhere: 0 } })).rejects.toMatchObject({ code: 'bad_doors' });
    await expect(
      saveRoom(player.id, room.id, { ...empty, doors: { [door.toRoomTypeId]: doorWallLength(door.side, type) } }),
    ).rejects.toMatchObject({ code: 'bad_doors' });

    const twin = links.find((l) => l !== door && l.side === door.side);
    if (twin) {
      await expect(
        saveRoom(player.id, room.id, { ...empty, doors: { [door.toRoomTypeId]: 0, [twin.toRoomTypeId]: 0 } }),
      ).rejects.toMatchObject({ code: 'bad_doors' });
    }
  });

  it('spreads doors out by default and nudges a clashing saved spot', () => {
    const type = { cols: 10, floorRows: 5 };
    const links = [
      { toRoomTypeId: 'a', side: 'north' as const },
      { toRoomTypeId: 'b', side: 'north' as const },
    ];
    expect(resolveDoorSpots(links, type)).toEqual([3, 6]);
    expect(resolveDoorSpots(links, type, { a: 6 })).toEqual([6, 7]);
    expect(resolveDoorSpots(links, type, { a: 99 })).toEqual([3, 6]);
  });
});
