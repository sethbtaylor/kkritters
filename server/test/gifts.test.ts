import { describe, expect, it } from 'vitest';
import type { ClothingItem, SendGiftInput } from '@kk/shared';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { acceptFriend, addFriend } from '../src/services/friends.ts';
import { listGifts, openGift, sendGift } from '../src/services/gifts.ts';
import { getOwnedQuantity } from '../src/services/inventory.ts';
import { adoptPet } from '../src/services/pets.ts';
import { wearItem } from '../src/services/wardrobe.ts';
import { createPlayer, firstItem, getCoins, giveItem, ledgerTotal, patchGameData, placeCloset, setCoins } from './helpers.ts';

async function friends() {
  const ann = await createPlayer('ann');
  const ben = await createPlayer('ben');
  await addFriend(ann.id, ben.id);
  await acceptFriend(ben.id, ann.id);
  return { ann, ben };
}

const gift = (to: string, extra: Partial<SendGiftInput>): SendGiftInput => ({
  to,
  coins: 0,
  itemId: null,
  quantity: 0,
  note: '',
  ...extra,
});

describe('gifts', () => {
  it('moves coins and items from sender to the gift, then to the recipient when opened', async () => {
    const { ann, ben } = await friends();
    const food = firstItem('food');
    await setCoins(ann.id, 300);
    const annFoodBefore = await getOwnedQuantity(prisma, ann.id, food.id);
    await giveItem(ann.id, food.id, 3);
    const benCoins = await getCoins(ben.id);
    const benFood = await getOwnedQuantity(prisma, ben.id, food.id);

    const { gift: sent, coins: annCoins } = await sendGift(ann.id, gift(ben.id, { coins: 120, itemId: food.id, quantity: 2, note: 'Happy day!' }));
    expect(annCoins).toBe(180);
    expect(sent).toMatchObject({ direction: 'sent', coins: 120, itemId: food.id, quantity: 2, opened: false, to: 'ben' });

    // Out of Ann's account straight away; not in Ben's yet.
    expect(await getCoins(ann.id)).toBe(180);
    expect(await getOwnedQuantity(prisma, ann.id, food.id)).toBe(annFoodBefore + 1);
    expect(await getCoins(ben.id)).toBe(benCoins);

    // Ben sees a wrapped present, contents hidden.
    const list = await listGifts(ben.id);
    expect(list.unopened).toBe(1);
    expect(list.gifts[0]).toMatchObject({ direction: 'received', from: 'ann', coins: 0, itemId: null, note: 'Happy day!', opened: false });

    const opened = await openGift(ben.id, sent.id);
    expect(opened.gift).toMatchObject({ coins: 120, itemId: food.id, quantity: 2, opened: true });
    expect(opened.coins).toBe(benCoins + 120);
    expect(await getOwnedQuantity(prisma, ben.id, food.id)).toBe(benFood + 2);

    // Opening twice changes nothing.
    expect((await openGift(ben.id, sent.id)).coins).toBe(benCoins + 120);
    expect(await getOwnedQuantity(prisma, ben.id, food.id)).toBe(benFood + 2);
    expect((await listGifts(ben.id)).unopened).toBe(0);

    const rows = await prisma.coinLedger.findMany({ where: { refId: sent.id }, orderBy: { id: 'asc' } });
    expect(rows.map((r) => [r.userId, r.delta, r.reason])).toEqual([
      [ann.id, -120, 'gift:send'],
      [ben.id, 120, 'gift:open'],
    ]);
    expect(await ledgerTotal(ben.id)).toBe(await getCoins(ben.id));
  });

  it('only the recipient can open a gift', async () => {
    const { ann, ben } = await friends();
    const cat = await createPlayer('cat');
    await setCoins(ann.id, 100);
    const { gift: sent } = await sendGift(ann.id, gift(ben.id, { coins: 10 }));
    await expect(openGift(ann.id, sent.id)).rejects.toMatchObject({ status: 404 });
    await expect(openGift(cat.id, sent.id)).rejects.toMatchObject({ status: 404 });
    await expect(openGift(ben.id, 'nope')).rejects.toMatchObject({ status: 404 });
  });

  it('only goes to accepted friends, never yourself', async () => {
    const ann = await createPlayer('ann');
    const ben = await createPlayer('ben');
    await setCoins(ann.id, 100);
    await expect(sendGift(ann.id, gift(ben.id, { coins: 5 }))).rejects.toMatchObject({ code: 'not_friends' });
    await addFriend(ann.id, ben.id); // asked but not answered
    await expect(sendGift(ann.id, gift(ben.id, { coins: 5 }))).rejects.toMatchObject({ code: 'not_friends' });
    await expect(sendGift(ann.id, gift(ann.id, { coins: 5 }))).rejects.toMatchObject({ code: 'self_gift' });
    expect(await getCoins(ann.id)).toBe(100);
  });

  it("refuses gifts you can't pay for and leaves everything as it was", async () => {
    const { ann, ben } = await friends();
    const food = firstItem('food');
    await setCoins(ann.id, 50);
    await giveItem(ann.id, food.id, 1);
    const owned = await getOwnedQuantity(prisma, ann.id, food.id);

    await expect(sendGift(ann.id, gift(ben.id, { coins: 60 }))).rejects.toMatchObject({ code: 'insufficient_funds' });
    await expect(sendGift(ann.id, gift(ben.id, { itemId: food.id, quantity: owned + 1 }))).rejects.toMatchObject({
      code: 'item_not_available',
    });
    // Coins are fine but the item isn't: the coins must not leave either.
    await expect(sendGift(ann.id, gift(ben.id, { coins: 10, itemId: food.id, quantity: owned + 1 }))).rejects.toMatchObject({
      code: 'item_not_available',
    });
    await expect(sendGift(ann.id, gift(ben.id, { itemId: 'food.not_real', quantity: 1 }))).rejects.toMatchObject({ status: 404 });

    expect(await getCoins(ann.id)).toBe(50);
    expect(await getOwnedQuantity(prisma, ann.id, food.id)).toBe(owned);
    expect(await prisma.gift.count()).toBe(0);
    // Failed sends don't use up the daily allowance.
    expect((await listGifts(ann.id)).sendsLeftToday).toBe(getGameData().social.giftsPerDay);
  });

  it("can't give away clothes a pet is wearing", async () => {
    const { ann, ben } = await friends();
    const hat = getGameData().items.find((i): i is ClothingItem => i.category === 'clothing' && i.slot === 'hat')!;
    const { species, colors } = getGameData();
    const pet = await adoptPet(ann.id, { name: 'Pip', speciesId: species[0]!.id, colorId: species[0]!.colorIds?.[0] ?? colors[0]!.id });
    await giveItem(ann.id, hat.id, 1);
    await placeCloset(ann.id);
    await wearItem(ann.id, pet.id, hat.id);
    const owned = await getOwnedQuantity(prisma, ann.id, hat.id);
    await expect(sendGift(ann.id, gift(ben.id, { itemId: hat.id, quantity: 1 }))).rejects.toMatchObject({ code: 'item_not_available' });
    expect(await getOwnedQuantity(prisma, ann.id, hat.id)).toBe(owned);
  });

  it('enforces the size limits, the daily limit and the word filter', async () => {
    const { ann, ben } = await friends();
    patchGameData((d) => {
      d.social.giftsPerDay = 2;
      d.social.giftMaxCoins = 50;
      d.social.giftMaxQuantity = 3;
    });
    const food = firstItem('food');
    await setCoins(ann.id, 1000);
    await giveItem(ann.id, food.id, 10);

    await expect(sendGift(ann.id, gift(ben.id, { coins: 51 }))).rejects.toMatchObject({ code: 'gift_too_big' });
    await expect(sendGift(ann.id, gift(ben.id, { itemId: food.id, quantity: 4 }))).rejects.toMatchObject({ code: 'gift_too_big' });
    await expect(sendGift(ann.id, gift(ben.id, { coins: 5, note: 'you are crap' }))).rejects.toMatchObject({ code: 'blocked_text' });
    await expect(sendGift(ann.id, gift(ben.id, {}))).rejects.toMatchObject({ code: 'empty_gift' });

    await sendGift(ann.id, gift(ben.id, { coins: 5 }));
    await sendGift(ann.id, gift(ben.id, { coins: 5 }));
    await expect(sendGift(ann.id, gift(ben.id, { coins: 5 }))).rejects.toMatchObject({ code: 'gifts_limited' });
    expect(await getCoins(ann.id)).toBe(990);
    expect((await listGifts(ann.id)).sendsLeftToday).toBe(0);
  });

  it("two sends racing for the same coins can't overspend", async () => {
    const { ann, ben } = await friends();
    await setCoins(ann.id, 100);
    const results = await Promise.allSettled([
      sendGift(ann.id, gift(ben.id, { coins: 80 })),
      sendGift(ann.id, gift(ben.id, { coins: 80 })),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await getCoins(ann.id)).toBe(20);
    expect(await prisma.gift.count()).toBe(1);
  });
});
