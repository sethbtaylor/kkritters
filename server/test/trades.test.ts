import { describe, expect, it } from 'vitest';
import type { ClothingItem } from '@kk/shared';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { acceptFriend, addFriend, removeFriend } from '../src/services/friends.ts';
import { getOwnedQuantity } from '../src/services/inventory.ts';
import { adoptPet } from '../src/services/pets.ts';
import { cancelTrade, confirmTrade, getTrade, listTrades, setTradeOffer, startTrade } from '../src/services/trades.ts';
import { wearItem } from '../src/services/wardrobe.ts';
import { createPlayer, firstItem, getCoins, giveItem, ledgerTotal, patchGameData, placeCloset, setCoins } from './helpers.ts';

async function friends() {
  const ann = await createPlayer('ann');
  const ben = await createPlayer('ben');
  await addFriend(ann.id, ben.id);
  await acceptFriend(ben.id, ann.id);
  return { ann, ben };
}

const offer = (coins: number, items: { itemId: string; quantity: number }[] = []) => ({ coins, items });

describe('trades', () => {
  it('swaps coins and items both ways once both players confirm', async () => {
    const { ann, ben } = await friends();
    const food = firstItem('food');
    const toy = firstItem('toy');
    await setCoins(ann.id, 300);
    await setCoins(ben.id, 50);
    await giveItem(ann.id, food.id, 3);
    await giveItem(ben.id, toy.id, 2);
    const annFood = await getOwnedQuantity(prisma, ann.id, food.id);
    const annToy = await getOwnedQuantity(prisma, ann.id, toy.id);
    const benFood = await getOwnedQuantity(prisma, ben.id, food.id);
    const benToy = await getOwnedQuantity(prisma, ben.id, toy.id);

    const started = await startTrade(ann.id, ben.id);
    expect(started).toMatchObject({ status: 'open', version: 0, me: { displayName: 'ann' }, them: { displayName: 'ben' } });
    // Ben sees it waiting on him straight away.
    expect((await listTrades(ben.id)).waitingOnYou).toBe(1);

    await setTradeOffer(ann.id, started.id, offer(100, [{ itemId: food.id, quantity: 2 }]));
    const v2 = await setTradeOffer(ben.id, started.id, offer(20, [{ itemId: toy.id, quantity: 1 }]));
    expect(v2.version).toBe(2);
    expect(v2.them).toMatchObject({ coins: 100, items: [{ itemId: food.id, quantity: 2 }] });

    // Nothing moves on the first confirm.
    const first = await confirmTrade(ann.id, started.id, { version: 2 });
    expect(first.trade).toMatchObject({ status: 'open', me: { confirmed: true }, them: { confirmed: false } });
    expect(await getCoins(ann.id)).toBe(300);
    expect((await listTrades(ben.id)).waitingOnYou).toBe(1);
    expect((await listTrades(ann.id)).waitingOnYou).toBe(0);

    const done = await confirmTrade(ben.id, started.id, { version: 2 });
    expect(done.trade.status).toBe('done');
    expect(done.coins).toBe(50 - 20 + 100);
    expect(await getCoins(ann.id)).toBe(300 - 100 + 20);
    expect(await getOwnedQuantity(prisma, ann.id, food.id)).toBe(annFood - 2);
    expect(await getOwnedQuantity(prisma, ann.id, toy.id)).toBe(annToy + 1);
    expect(await getOwnedQuantity(prisma, ben.id, food.id)).toBe(benFood + 2);
    expect(await getOwnedQuantity(prisma, ben.id, toy.id)).toBe(benToy - 1);

    const rows = await prisma.coinLedger.findMany({ where: { refId: started.id }, orderBy: { id: 'asc' } });
    expect(rows.map((r) => [r.userId, r.delta, r.reason])).toEqual([
      [ann.id, -100, 'trade:give'],
      [ben.id, 100, 'trade:get'],
      [ben.id, -20, 'trade:give'],
      [ann.id, 20, 'trade:get'],
    ]);
    // Coins only moved between the two; none were made or lost.
    expect(rows.reduce((sum, r) => sum + r.delta, 0)).toBe(0);

    // A finished trade can't be confirmed again, and they can start a fresh one.
    await expect(confirmTrade(ann.id, started.id, { version: 2 })).rejects.toMatchObject({ code: 'trade_closed' });
    expect((await listTrades(ann.id)).recent.map((t) => t.id)).toContain(started.id);
    expect((await startTrade(ben.id, ann.id)).id).not.toBe(started.id);
  });

  it('any change clears both confirmations, and a stale confirm is refused', async () => {
    const { ann, ben } = await friends();
    await setCoins(ann.id, 100);
    await setCoins(ben.id, 100);
    const t = await startTrade(ann.id, ben.id);
    await setTradeOffer(ann.id, t.id, offer(10));
    await setTradeOffer(ben.id, t.id, offer(10));
    await confirmTrade(ann.id, t.id, { version: 2 });

    // Ben sneaks his coins down after Ann said yes.
    const changed = await setTradeOffer(ben.id, t.id, offer(1));
    expect(changed).toMatchObject({ version: 3, me: { confirmed: false }, them: { confirmed: false } });
    expect((await getTrade(ann.id, t.id)).waitingOnYou).toBe(true);

    // Ben confirming the new version doesn't complete it: Ann's yes was for version 2.
    const benYes = await confirmTrade(ben.id, t.id, { version: 3 });
    expect(benYes.trade.status).toBe('open');
    expect(await getCoins(ann.id)).toBe(100);

    // Ann confirming what she saw before the change is refused.
    await expect(confirmTrade(ann.id, t.id, { version: 2 })).rejects.toMatchObject({ status: 409, code: 'trade_changed' });
    expect((await confirmTrade(ann.id, t.id, { version: 3 })).trade.status).toBe('done');
    expect(await getCoins(ann.id)).toBe(91);
  });

  it('refuses the swap and moves nothing if someone no longer has what they offered', async () => {
    const { ann, ben } = await friends();
    const hat = getGameData().items.find((i): i is ClothingItem => i.category === 'clothing' && i.slot === 'hat')!;
    const { species, colors } = getGameData();
    const pet = await adoptPet(ann.id, { name: 'Pip', speciesId: species[0]!.id, colorId: species[0]!.colorIds?.[0] ?? colors[0]!.id });
    await giveItem(ann.id, hat.id, 1);
    const spareHats = (await getOwnedQuantity(prisma, ann.id, hat.id)) - 0;
    await setCoins(ben.id, 200);

    const t = await startTrade(ann.id, ben.id);
    await setTradeOffer(ann.id, t.id, offer(0, [{ itemId: hat.id, quantity: spareHats }]));
    await setTradeOffer(ben.id, t.id, offer(150));
    await confirmTrade(ann.id, t.id, { version: 2 });

    // Ann puts the hat on her pet, so it's no longer spare.
    await placeCloset(ann.id);
    await wearItem(ann.id, pet.id, hat.id);
    await expect(confirmTrade(ben.id, t.id, { version: 2 })).rejects.toMatchObject({ code: 'trade_short', message: expect.stringContaining('ann') });
    expect(await getCoins(ben.id)).toBe(200);
    expect(await getOwnedQuantity(prisma, ben.id, hat.id)).toBe(0);
    // Ben's confirm rolled back; the trade is still open for them to fix.
    expect((await getTrade(ben.id, t.id))).toMatchObject({ status: 'open', me: { confirmed: false }, them: { confirmed: true } });

    // Same if Ben spends his coins.
    await setTradeOffer(ann.id, t.id, offer(0));
    await confirmTrade(ann.id, t.id, { version: 3 });
    await setCoins(ben.id, 100);
    await expect(confirmTrade(ben.id, t.id, { version: 3 })).rejects.toMatchObject({ code: 'trade_short', message: expect.stringMatching(/^You /) });
    expect(await getCoins(ann.id)).toBe(await ledgerTotal(ann.id));
  });

  it('checks offers against limits and spare items', async () => {
    const { ann, ben } = await friends();
    const food = firstItem('food');
    patchGameData((d) => {
      d.social.tradeMaxCoins = 50;
      d.social.tradeMaxItemKinds = 1;
      d.social.tradeMaxQuantity = 2;
    });
    await setCoins(ann.id, 1000);
    await giveItem(ann.id, food.id, 5);
    const t = await startTrade(ann.id, ben.id);

    await expect(setTradeOffer(ann.id, t.id, offer(51))).rejects.toMatchObject({ code: 'trade_too_big' });
    await expect(setTradeOffer(ann.id, t.id, offer(0, [{ itemId: food.id, quantity: 3 }]))).rejects.toMatchObject({ code: 'trade_too_big' });
    const toy = firstItem('toy');
    await expect(
      setTradeOffer(ann.id, t.id, offer(0, [{ itemId: food.id, quantity: 1 }, { itemId: toy.id, quantity: 1 }])),
    ).rejects.toMatchObject({ code: 'trade_too_big' });
    await expect(setTradeOffer(ann.id, t.id, offer(0, [{ itemId: 'nope', quantity: 1 }]))).rejects.toMatchObject({ status: 404 });
    // Ben has no coins to offer.
    await setCoins(ben.id, 0);
    await expect(setTradeOffer(ben.id, t.id, offer(10))).rejects.toMatchObject({ code: 'insufficient_funds' });
    // An empty trade can't be confirmed.
    await expect(confirmTrade(ann.id, t.id, { version: 0 })).rejects.toMatchObject({ code: 'empty_trade' });
    // A one-sided trade is fine.
    await setTradeOffer(ann.id, t.id, offer(50, [{ itemId: food.id, quantity: 2 }]));
    expect((await getTrade(ben.id, t.id)).them.coins).toBe(50);
  });

  it('only friends can trade, one open trade per pair, and outsiders see nothing', async () => {
    const { ann, ben } = await friends();
    const cat = await createPlayer('cat');
    await expect(startTrade(ann.id, cat.id)).rejects.toMatchObject({ code: 'not_friends' });
    await expect(startTrade(ann.id, ann.id)).rejects.toMatchObject({ code: 'self_trade' });

    const t = await startTrade(ann.id, ben.id);
    expect((await startTrade(ann.id, ben.id)).id).toBe(t.id);
    expect((await startTrade(ben.id, ann.id)).id).toBe(t.id);
    await expect(getTrade(cat.id, t.id)).rejects.toMatchObject({ status: 404 });
    await expect(setTradeOffer(cat.id, t.id, offer(0))).rejects.toMatchObject({ status: 404 });
    await expect(cancelTrade(cat.id, t.id)).rejects.toMatchObject({ status: 404 });

    // Unfriending calls it off.
    await removeFriend(ben.id, ann.id);
    expect((await getTrade(ann.id, t.id)).status).toBe('cancelled');
    await expect(setTradeOffer(ann.id, t.id, offer(0))).rejects.toMatchObject({ code: 'trade_closed' });
  });

  it('either player can call a trade off', async () => {
    const { ann, ben } = await friends();
    await setCoins(ann.id, 100);
    const t = await startTrade(ann.id, ben.id);
    await setTradeOffer(ann.id, t.id, offer(40));
    await confirmTrade(ann.id, t.id, { version: 1 });
    expect((await cancelTrade(ben.id, t.id)).status).toBe('cancelled');
    expect((await cancelTrade(ann.id, t.id)).status).toBe('cancelled');
    await expect(confirmTrade(ben.id, t.id, { version: 1 })).rejects.toMatchObject({ code: 'trade_closed' });
    expect(await getCoins(ann.id)).toBe(100);
    expect((await listTrades(ann.id)).open).toHaveLength(0);
  });
});
