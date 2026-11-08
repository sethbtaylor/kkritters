import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { SESSION_COOKIE } from '../src/auth/sessions.ts';
import { prisma } from '../src/db.ts';
import { getGameData } from '../src/gameData.ts';
import { getOwnedQuantity } from '../src/services/inventory.ts';
import { buyItem } from '../src/services/shop.ts';
import { createPlayer, firstItem, getCoins, ledgerTotal, patchGameData, setCoins } from './helpers.ts';

describe('shop', () => {
  it('charges the price from items.json and adds the item', async () => {
    const player = await createPlayer();
    const item = firstItem('furniture');
    const before = await getCoins(player.id);
    const owned = await getOwnedQuantity(prisma, player.id, item.id);

    const result = await buyItem(player.id, item.id, 2);

    expect(result.coins).toBe(before - item.price * 2);
    expect(result.quantity).toBe(owned + 2);
    expect(await getCoins(player.id)).toBe(result.coins);
    expect(await ledgerTotal(player.id)).toBe(result.coins);
  });

  it('ignores any price the client tries to send', async () => {
    const player = await createPlayer();
    const item = firstItem('toy');
    const before = await getCoins(player.id);

    const res = await request(createApp({ authRateLimit: false }))
      .post('/api/shop/buy')
      .set('Cookie', `${SESSION_COOKIE}=${player.token}`)
      .send({ itemId: item.id, quantity: 1, price: 0, total: 0 });

    expect(res.status).toBe(200);
    expect(res.body.coins).toBe(before - item.price);
  });

  it('refuses unknown, retired and not-for-sale items', async () => {
    const player = await createPlayer();
    await expect(buyItem(player.id, 'food.does_not_exist', 1)).rejects.toMatchObject({ code: 'not_for_sale' });

    const [a, b] = getGameData().items;
    patchGameData((data) => {
      data.items[0] = { ...data.items[0]!, retired: true };
      data.items[1] = { ...data.items[1]!, buyable: false };
    });
    await expect(buyItem(player.id, a!.id, 1)).rejects.toMatchObject({ code: 'not_for_sale' });
    await expect(buyItem(player.id, b!.id, 1)).rejects.toMatchObject({ code: 'not_for_sale' });
  });

  it('refuses bad quantities', async () => {
    const player = await createPlayer();
    const item = firstItem('food');
    const max = getGameData().config.shop.maxQuantityPerPurchase;
    for (const qty of [0, -1, 1.5, max + 1]) {
      await expect(buyItem(player.id, item.id, qty)).rejects.toMatchObject({ code: 'invalid_quantity' });
    }
  });

  it('changes nothing when the player cannot afford it', async () => {
    const player = await createPlayer();
    const item = firstItem('clothing');
    await setCoins(player.id, item.price - 1);

    await expect(buyItem(player.id, item.id, 1)).rejects.toMatchObject({ code: 'insufficient_funds' });
    expect(await getOwnedQuantity(prisma, player.id, item.id)).toBe(0);
    expect(await getCoins(player.id)).toBe(item.price - 1);
  });

  it('lets only one of two simultaneous purchases through when coins cover one', async () => {
    const player = await createPlayer();
    const item = firstItem('clothing');
    await setCoins(player.id, item.price);

    const results = await Promise.allSettled([buyItem(player.id, item.id, 1), buyItem(player.id, item.id, 1)]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await getOwnedQuantity(prisma, player.id, item.id)).toBe(1);
    expect(await getCoins(player.id)).toBe(0);
  });
});
