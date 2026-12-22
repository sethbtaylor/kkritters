import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GARAGE_ROOM, STARTER_HOME } from '@kk/shared';
import { DATA_DIR, GameDataError, loadGameData } from '../src/gameData.ts';

let dir: string | undefined;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

/** Copies the real data files to a temp folder and lets the test break one of them. */
function withEditedFile(file: string, edit: (json: any) => void) {
  dir = mkdtempSync(path.join(tmpdir(), 'kk-data-'));
  cpSync(DATA_DIR, dir, { recursive: true });
  const full = path.join(dir, file);
  const json = JSON.parse(readFileSync(full, 'utf8'));
  edit(json);
  writeFileSync(full, JSON.stringify(json));
  return dir;
}

describe('game data', () => {
  it('loads the shipped data files', () => {
    const data = loadGameData();
    expect(data.species.length).toBeGreaterThanOrEqual(6);
    expect(data.species.filter((s) => s.family === 'Dog').length).toBeGreaterThan(1);
    expect(data.items.length).toBeGreaterThanOrEqual(30);
  });

  it('has adoptable sea pets and an underwater home for them to dive to', () => {
    const data = loadGameData();
    const sea = data.species.filter((s) => s.marine);
    expect(sea.map((s) => s.id).sort()).toEqual(['dolphin', 'octopus', 'sea_turtle', 'shark']);
    expect(sea.every((s) => !s.farmAnimal)).toBe(true);
    const reef = data.homes.filter((h) => h.underwater);
    expect(reef).toHaveLength(1);
    expect(reef[0]!.price).toBeGreaterThan(0);
    expect(reef[0]!.rooms.some((r) => r.roomTypeId === GARAGE_ROOM)).toBe(true);
  });

  it('rejects a misspelled key', () => {
    const d = withEditedFile('items.json', (items) => {
      items[0].efects = items[0].effects;
      delete items[0].effects;
    });
    expect(() => loadGameData(d)).toThrow(GameDataError);
  });

  it('rejects references to items that do not exist', () => {
    const d = withEditedFile('game.json', (game) => {
      game.starterKit.push({ itemId: 'food.imaginary', quantity: 1 });
    });
    expect(() => loadGameData(d)).toThrow(/food\.imaginary/);
  });

  it('ships a flying ride, and rides stay on the road unless they say otherwise', () => {
    const { vehicles } = loadGameData();
    expect(vehicles.some((v) => v.flies && !v.retired)).toBe(true);
    expect(vehicles.find((v) => v.id === 'acorn-scooter')?.flies).toBe(false);
  });

  it('rejects a ride slower than walking', () => {
    const d = withEditedFile('vehicles.json', (rides) => {
      rides[0].speed = 0.5;
    });
    expect(() => loadGameData(d)).toThrow(/vehicles\.json/);
  });

  it('rejects wheel prizes that give unknown or retired items', () => {
    const unknown = withEditedFile('wheel.json', (wheel) => {
      wheel.prizes.push({ id: 'mystery', kind: 'item', itemId: 'toy.imaginary', weight: 1 });
    });
    expect(() => loadGameData(unknown)).toThrow(/toy\.imaginary/);
    rmSync(unknown, { recursive: true, force: true });

    const prize = loadGameData().wheel.prizes.find((p) => p.kind === 'item');
    if (prize?.kind !== 'item') return;
    const retired = withEditedFile('items.json', (items) => {
      items.find((i: { id: string }) => i.id === prize.itemId).retired = true;
    });
    expect(() => loadGameData(retired)).toThrow(`retired item "${prize.itemId}"`);
  });

  it('rejects duplicate ids and ids in the wrong category', () => {
    const dup = withEditedFile('items.json', (items) => items.push({ ...items[0] }));
    expect(() => loadGameData(dup)).toThrow(/duplicate/);
    rmSync(dup, { recursive: true, force: true });

    const wrong = withEditedFile('items.json', (items) => {
      items[0].id = 'toy.sneaky';
    });
    expect(() => loadGameData(wrong)).toThrow(GameDataError);
  });

  it('checks homes: a free starter apartment, and rooms that exist, each once', () => {
    const paid = withEditedFile('homes.json', (homes) => {
      homes.find((h: { id: string }) => h.id === 'apartment').price = 10;
    });
    expect(() => loadGameData(paid)).toThrow(/starter home "apartment"/);
    rmSync(paid, { recursive: true, force: true });

    // Placed far away so only the problem under test shows up.
    const farBox = (roomTypeId: string) => ({ roomTypeId, x: 20, y: 20, w: 1, h: 1 });
    const unknown = withEditedFile('homes.json', (homes) => homes[1].rooms.push(farBox('ballroom')));
    expect(() => loadGameData(unknown)).toThrow(/unknown room "ballroom"/);
    rmSync(unknown, { recursive: true, force: true });

    dir = withEditedFile('homes.json', (homes) => homes[1].rooms.push(farBox(homes[1].rooms[0].roomTypeId)));
    expect(() => loadGameData(dir)).toThrow(/twice/);
  });

  it('checks that floor-plan rooms do not overlap', () => {
    const shipped = loadGameData();
    for (const home of shipped.homes) expect(home.roomTypeIds).toEqual(home.rooms.map((r) => r.roomTypeId));

    dir = withEditedFile('homes.json', (homes) => {
      homes[1].rooms[1] = { ...homes[1].rooms[1], x: homes[1].rooms[0].x + 1, y: homes[1].rooms[0].y };
    });
    expect(() => loadGameData(dir)).toThrow(/overlapping/);
  });

  it('gives every home for sale a garage; the apartment uses the parking spot instead', () => {
    const { homes, roomsById } = loadGameData();
    expect(roomsById.has(GARAGE_ROOM)).toBe(true);
    for (const home of homes) expect(home.roomTypeIds.includes(GARAGE_ROOM)).toBe(home.id !== STARTER_HOME);
  });
});
