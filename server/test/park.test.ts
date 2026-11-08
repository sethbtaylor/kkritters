import { describe, expect, it } from 'vitest';
import { STARTER_HOME } from '@kk/shared';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { getHouse } from '../src/services/house.ts';
import { listNeighborhood, listParkPlayers, visitHome } from '../src/services/park.ts';
import { adoptPet } from '../src/services/pets.ts';
import { createPlayer } from './helpers.ts';

describe('park', () => {
  it('lists the other players with only public details', async () => {
    const me = await createPlayer('me');
    const friend = await createPlayer('friend');
    const { species } = getGameData();
    await adoptPet(friend.id, { name: 'Pal', speciesId: species[0]!.id, colorId: species[0]!.colorIds![0]! });

    const players = await listParkPlayers(me.id);
    expect(players.map((p) => p.displayName)).toEqual(['friend']);
    expect(players[0]).toMatchObject({ petCount: 1, vehicleId: null, pet: { speciesId: species[0]!.id } });
    expect(Object.keys(players[0]!).sort()).toEqual(['displayName', 'friend', 'id', 'pet', 'petCount', 'vehicleId']);
  });

  it('lists every home in sign-up order, yours included', async () => {
    const first = await createPlayer('first');
    const second = await createPlayer('second');
    await prisma.user.update({ where: { id: first.id }, data: { createdAt: new Date(Date.now() - 60_000) } });
    // A home that's no longer in homes.json shows as the starter home.
    await prisma.user.update({ where: { id: second.id }, data: { homeId: 'gone_home' } });

    const homes = await listNeighborhood();
    expect(homes).toEqual([
      { userId: first.id, displayName: 'first', homeId: STARTER_HOME },
      { userId: second.id, displayName: 'second', homeId: STARTER_HOME },
    ]);
  });

  it('shows a friend home without changing anything, and not your own', async () => {
    const me = await createPlayer('me');
    const friend = await createPlayer('friend');

    const visit = await visitHome(me.id, friend.id);
    expect(visit.rooms).toEqual([]);
    // Visiting must not create rooms for the friend.
    expect(await prisma.room.count({ where: { userId: friend.id } })).toBe(0);

    await getHouse(friend.id); // the friend opens their own house
    expect((await visitHome(me.id, friend.id)).rooms).toHaveLength(getGameData().homesById.get(STARTER_HOME)!.roomTypeIds.length);

    await expect(visitHome(me.id, me.id)).rejects.toMatchObject({ status: 404 });
    await expect(visitHome(me.id, 'nobody')).rejects.toMatchObject({ status: 404 });
  });
});
