import { describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { acceptFriend, addFriend, listFriends, removeFriend } from '../src/services/friends.ts';
import { listParkPlayers, visitHome } from '../src/services/park.ts';
import { createPlayer, patchGameData } from './helpers.ts';

describe('friends', () => {
  it('sends a request, shows it on both sides, and becomes friends when accepted', async () => {
    const ann = await createPlayer('ann');
    const ben = await createPlayer('ben');

    expect(await addFriend(ann.id, ben.id)).toEqual({ friend: 'sent' });
    expect((await listFriends(ann.id)).outgoing.map((p) => p.displayName)).toEqual(['ben']);
    expect((await listFriends(ben.id)).incoming.map((p) => p.displayName)).toEqual(['ann']);
    expect((await listParkPlayers(ben.id))[0]).toMatchObject({ displayName: 'ann', friend: 'received' });

    // Only the one who was asked can accept.
    await expect(acceptFriend(ann.id, ben.id)).rejects.toMatchObject({ status: 404 });
    expect(await acceptFriend(ben.id, ann.id)).toEqual({ friend: 'friends' });
    expect(await acceptFriend(ben.id, ann.id)).toEqual({ friend: 'friends' }); // double tap is fine

    for (const [me, other] of [[ann, 'ben'], [ben, 'ann']] as const) {
      const list = await listFriends(me.id);
      expect(list.friends.map((p) => p.displayName)).toEqual([other]);
      expect(list.incoming).toEqual([]);
      expect(list.outgoing).toEqual([]);
    }
    expect((await visitHome(ann.id, ben.id)).player.friend).toBe('friends');
  });

  it('accepts instead of sending when the other player already asked', async () => {
    const ann = await createPlayer('ann');
    const ben = await createPlayer('ben');
    await addFriend(ann.id, ben.id);
    expect(await addFriend(ben.id, ann.id)).toEqual({ friend: 'friends' });
    expect(await prisma.friendship.count()).toBe(1);
  });

  it('declining, taking back and unfriending all remove the pair', async () => {
    const ann = await createPlayer('ann');
    const ben = await createPlayer('ben');

    await addFriend(ann.id, ben.id);
    await removeFriend(ben.id, ann.id); // ben says no
    expect((await listFriends(ann.id)).outgoing).toEqual([]);

    await addFriend(ann.id, ben.id);
    await removeFriend(ann.id, ben.id); // ann takes it back
    expect((await listFriends(ben.id)).incoming).toEqual([]);

    await addFriend(ann.id, ben.id);
    await acceptFriend(ben.id, ann.id);
    await removeFriend(ben.id, ann.id); // unfriend
    expect((await listFriends(ann.id)).friends).toEqual([]);
    expect(await prisma.friendship.count()).toBe(0);
  });

  it('refuses yourself and unknown players', async () => {
    const ann = await createPlayer('ann');
    await expect(addFriend(ann.id, ann.id)).rejects.toMatchObject({ status: 400 });
    await expect(addFriend(ann.id, 'nobody')).rejects.toMatchObject({ status: 404 });
  });

  it('limits new requests per day, but asking again while one waits is free', async () => {
    patchGameData((d) => {
      d.social.friendRequestsPerDay = 2;
    });
    const ann = await createPlayer('ann');
    const [ben, cat, dot] = [await createPlayer('ben'), await createPlayer('cat'), await createPlayer('dot')];

    await addFriend(ann.id, ben.id);
    await addFriend(ann.id, ben.id); // already waiting: not counted
    await addFriend(ann.id, cat.id);
    await expect(addFriend(ann.id, dot.id)).rejects.toMatchObject({ status: 409, code: 'friend_requests_limited' });

    // Ask-decline-ask spam runs into the same limit.
    await removeFriend(ben.id, ann.id);
    await expect(addFriend(ann.id, ben.id)).rejects.toMatchObject({ code: 'friend_requests_limited' });

    // Saying yes to someone who asked you isn't a new request.
    await addFriend(dot.id, ann.id);
    expect(await addFriend(ann.id, dot.id)).toEqual({ friend: 'friends' });
  });

  it('lists friends first in the park', async () => {
    const me = await createPlayer('me');
    await createPlayer('aaron');
    const zed = await createPlayer('zed');
    await addFriend(me.id, zed.id);
    await acceptFriend(zed.id, me.id);
    expect((await listParkPlayers(me.id)).map((p) => [p.displayName, p.friend])).toEqual([
      ['zed', 'friends'],
      ['aaron', 'none'],
    ]);
  });
});
