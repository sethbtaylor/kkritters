import { readFileSync, rmSync, cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { SESSION_COOKIE } from '../src/auth/sessions.ts';
import { prisma } from '../src/db.ts';
import { DATA_DIR, getGameData, loadGameData } from '../src/gameData.ts';
import { getOwnedQuantity } from '../src/services/inventory.ts';
import { buyThemePack } from '../src/services/shop.ts';
import { createPlayer, getCoins, giveItem, ledgerTotal, setCoins } from './helpers.ts';

const pack = () => getGameData().themes[0]!;
const priceOf = (id: string) => getGameData().itemsById.get(id)!.price;
const setPrice = (ids: string[]) => Math.round((ids.reduce((s, id) => s + priceOf(id), 0) * (100 - pack().discountPercent)) / 100);

describe('theme sets', () => {
  it('ships five sets that are cheaper together than one piece at a time', () => {
    const { themes } = getGameData();
    expect(themes.map((t) => t.id)).toEqual(['princess', 'jungle', 'pirate', 'kitchen', 'backyard']);
    for (const t of themes) {
      const separate = t.itemIds.reduce((s, id) => s + priceOf(id), 0);
      expect(t.discountPercent).toBeGreaterThan(0);
      expect(setPrice(t.itemIds)).toBeLessThan(separate);
    }
  });

  it('charges the discounted set price and gives one of each piece', async () => {
    const player = await createPlayer();
    await setCoins(player.id, 5000);
    const { itemIds } = pack();
    const ledgerBefore = await ledgerTotal(player.id);

    const result = await buyThemePack(player.id, pack().id);

    expect(result.paid).toBe(setPrice(itemIds));
    expect(result.coins).toBe(5000 - result.paid);
    expect(result.items.map((i) => i.itemId)).toEqual(itemIds);
    for (const id of itemIds) expect(await getOwnedQuantity(prisma, player.id, id)).toBe(1);
    expect(await getCoins(player.id)).toBe(result.coins);
    expect((await ledgerTotal(player.id)) - ledgerBefore).toBe(-result.paid);
  });

  it('only charges for the pieces the player is missing', async () => {
    const player = await createPlayer();
    await setCoins(player.id, 5000);
    const [first, second, ...rest] = pack().itemIds;
    await giveItem(player.id, first!, 2);
    await giveItem(player.id, second!);

    const result = await buyThemePack(player.id, pack().id);

    expect(result.paid).toBe(setPrice(rest));
    expect(result.items.map((i) => i.itemId)).toEqual(rest);
    expect(await getOwnedQuantity(prisma, player.id, first!)).toBe(2);
    expect(await getOwnedQuantity(prisma, player.id, second!)).toBe(1);
  });

  it('refuses when the player already has every piece', async () => {
    const player = await createPlayer();
    for (const id of pack().itemIds) await giveItem(player.id, id);
    const before = await getCoins(player.id);

    await expect(buyThemePack(player.id, pack().id)).rejects.toMatchObject({ code: 'already_owned' });
    expect(await getCoins(player.id)).toBe(before);
  });

  it('refuses unknown sets', async () => {
    const player = await createPlayer();
    await expect(buyThemePack(player.id, 'spaceship')).rejects.toMatchObject({ code: 'not_for_sale' });
  });

  it('changes nothing when the player cannot afford the set', async () => {
    const player = await createPlayer();
    const price = setPrice(pack().itemIds);
    await setCoins(player.id, price - 1);

    await expect(buyThemePack(player.id, pack().id)).rejects.toMatchObject({ code: 'insufficient_funds' });
    expect(await getCoins(player.id)).toBe(price - 1);
    for (const id of pack().itemIds) expect(await getOwnedQuantity(prisma, player.id, id)).toBe(0);
  });

  it('works through the API and ignores any price the client sends', async () => {
    const player = await createPlayer();
    await setCoins(player.id, 5000);

    const res = await request(createApp({ authRateLimit: false }))
      .post(`/api/shop/packs/${pack().id}/buy`)
      .set('Cookie', `${SESSION_COOKIE}=${player.token}`)
      .send({ price: 1, paid: 1 });

    expect(res.status).toBe(200);
    expect(res.body.paid).toBe(setPrice(pack().itemIds));
    expect(res.body.coins).toBe(5000 - res.body.paid);
  });

  it('lists the sets in the public catalog', async () => {
    const res = await request(createApp({ authRateLimit: false })).get('/api/catalog');
    expect(res.body.themes.map((t: { id: string }) => t.id)).toEqual(getGameData().themes.map((t) => t.id));
  });
});

describe('themes.json checks', () => {
  function withEditedThemes(edit: (json: any[]) => void) {
    const dir = mkdtempSync(path.join(tmpdir(), 'kk-data-'));
    cpSync(DATA_DIR, dir, { recursive: true });
    const file = path.join(dir, 'themes.json');
    const json = JSON.parse(readFileSync(file, 'utf8'));
    edit(json);
    writeFileSync(file, JSON.stringify(json));
    return dir;
  }

  it('rejects sets with unknown items', () => {
    const dir = withEditedThemes((themes) => themes[0].itemIds.push('furniture.imaginary'));
    try {
      expect(() => loadGameData(dir)).toThrow(/furniture\.imaginary/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects a piece that is in two sets', () => {
    const dir = withEditedThemes((themes) => themes[1].itemIds.push(themes[0].itemIds[0]));
    try {
      expect(() => loadGameData(dir)).toThrow(/is in both/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
