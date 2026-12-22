// Loads and validates the editable balance files in server/data/. The server refuses to
// start if anything is malformed or points at an id that doesn't exist.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  challengesSchema,
  CLOTHING_SLOTS,
  colorSchema,
  gameConfigSchema,
  healthSchema,
  homeSchema,
  STARTER_HOME,
  itemSchema,
  jobsSchema,
  minigameSchema,
  paintingSchema,
  fashionSchema,
  farmFieldSchema,
  FARM_GATE,
  gardenRect,
  roomTypeSchema,
  socialSchema,
  speciesSchema,
  themePackSchema,
  triviaQuestionSchema,
  vehicleSchema,
  wheelSchema,
  type Challenge,
  type Color,
  type GameConfig,
  type HealthConfig,
  type Home,
  type Item,
  type JobsConfig,
  type Minigame,
  type PaintingConfig,
  type FashionConfig,
  type FarmFieldConfig,
  type RoomType,
  type SocialConfig,
  type Species,
  type ThemePack,
  type TriviaQuestion,
  type Vehicle,
  type WheelConfig,
} from '@kk/shared';
import { SERVER_ROOT } from './lib/paths.ts';

export interface GameData {
  config: GameConfig;
  species: Species[];
  colors: Color[];
  items: Item[];
  rooms: RoomType[];
  minigames: Minigame[];
  trivia: TriviaQuestion[];
  vehicles: Vehicle[];
  social: SocialConfig;
  wheel: WheelConfig;
  health: HealthConfig;
  themes: ThemePack[];
  homes: Home[];
  jobs: JobsConfig;
  painting: PaintingConfig;
  fashion: FashionConfig;
  farmField: FarmFieldConfig;
  challenges: Challenge[];
  speciesById: Map<string, Species>;
  colorsById: Map<string, Color>;
  itemsById: Map<string, Item>;
  roomsById: Map<string, RoomType>;
  minigamesById: Map<string, Minigame>;
  triviaById: Map<string, TriviaQuestion>;
  vehiclesById: Map<string, Vehicle>;
  themesById: Map<string, ThemePack>;
  homesById: Map<string, Home>;
}

export class GameDataError extends Error {}

export const DATA_DIR = path.join(SERVER_ROOT, 'data');

function readJson<S extends z.ZodType>(dir: string, file: string, schema: S): z.output<S> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
  } catch (err) {
    throw new GameDataError(`${file}: ${(err as Error).message}`);
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new GameDataError(`${file} is invalid:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

function indexById<T extends { id: string }>(list: T[], file: string, problems: string[]) {
  const map = new Map<string, T>();
  for (const entry of list) {
    if (map.has(entry.id)) problems.push(`${file}: duplicate id "${entry.id}"`);
    map.set(entry.id, entry);
  }
  return map;
}

export function loadGameData(dir = DATA_DIR): GameData {
  const config = readJson(dir, 'game.json', gameConfigSchema);
  const colors = readJson(dir, 'colors.json', z.array(colorSchema).min(1));
  const species = readJson(dir, 'species.json', z.array(speciesSchema).min(1));
  const items = readJson(dir, 'items.json', z.array(itemSchema));
  const rooms = readJson(dir, 'rooms.json', z.array(roomTypeSchema).min(1));
  const minigames = readJson(dir, 'minigames.json', z.array(minigameSchema));
  const trivia = readJson(dir, 'trivia.json', z.array(triviaQuestionSchema));
  const vehicles = readJson(dir, 'vehicles.json', z.array(vehicleSchema));
  const social = readJson(dir, 'social.json', socialSchema);
  const wheel = readJson(dir, 'wheel.json', wheelSchema);
  const health = readJson(dir, 'health.json', healthSchema);
  const themes = readJson(dir, 'themes.json', z.array(themePackSchema));
  const homes = readJson(dir, 'homes.json', z.array(homeSchema).min(1));
  const jobs = readJson(dir, 'jobs.json', jobsSchema);
  const painting = readJson(dir, 'painting.json', paintingSchema);
  const fashion = readJson(dir, 'fashion.json', fashionSchema);
  const farmField = readJson(dir, 'farmfield.json', farmFieldSchema);
  const challenges = readJson(dir, 'challenges.json', challengesSchema);

  const problems: string[] = [];
  const colorsById = indexById(colors, 'colors.json', problems);
  const speciesById = indexById(species, 'species.json', problems);
  const itemsById = indexById(items, 'items.json', problems);
  const roomsById = indexById(rooms, 'rooms.json', problems);
  const minigamesById = indexById(minigames, 'minigames.json', problems);
  const triviaById = indexById(trivia, 'trivia.json', problems);
  const vehiclesById = indexById(vehicles, 'vehicles.json', problems);
  const themesById = indexById(themes, 'themes.json', problems);
  const homesById = indexById(homes, 'homes.json', problems);
  indexById(jobs.jobs, 'jobs.json', problems);
  indexById(challenges, 'challenges.json', problems);
  for (const c of challenges) {
    if (c.metric === 'game_rounds' && !minigamesById.has(c.gameId)) {
      problems.push(`challenges.json: "${c.id}" points at unknown game "${c.gameId}"`);
    }
  }
  if (homesById.get(STARTER_HOME)?.price !== 0) {
    problems.push(`homes.json: the starter home "${STARTER_HOME}" must exist and be free (new players start in it)`);
  }
  for (const home of homes) {
    const seen = new Set<string>();
    for (const roomTypeId of home.roomTypeIds) {
      if (!roomsById.has(roomTypeId)) problems.push(`homes.json: "${home.id}" has unknown room "${roomTypeId}"`);
      if (seen.has(roomTypeId)) problems.push(`homes.json: "${home.id}" lists "${roomTypeId}" twice`);
      seen.add(roomTypeId);
    }
    // Floor-plan boxes may leave gaps (hallways) but must not overlap.
    home.rooms.forEach((a, i) => {
      for (const b of home.rooms.slice(i + 1)) {
        if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
          problems.push(`homes.json: "${home.id}" floor plan has "${a.roomTypeId}" overlapping "${b.roomTypeId}"`);
        }
      }
    });
  }

  for (const item of items) {
    if (item.category !== 'food' || !item.growMinutes) continue;
    const produce = item.produceId ? itemsById.get(item.produceId) : undefined;
    if (produce?.category !== 'food' || produce.growMinutes) problems.push(`items.json: seed "${item.id}" must point to a harvestable food item`);
  }

  for (const item of items) {
    if (item.category !== 'furniture' || !item.farmAnimal) continue;
    const { speciesId, colorId, eggId } = item.farmAnimal;
    if (!speciesById.get(speciesId)?.farmAnimal) problems.push(`items.json: farm animal "${item.id}" must point to a species with "farmAnimal": true`);
    if (!colorsById.has(colorId)) problems.push(`items.json: farm animal "${item.id}" has unknown color "${colorId}"`);
    const egg = itemsById.get(eggId);
    if (egg?.category !== 'food' || egg.growMinutes) problems.push(`items.json: farm animal "${item.id}" must lay a food item`);
  }

  for (const s of species) {
    for (const colorId of s.colorIds ?? []) {
      if (!colorsById.has(colorId)) problems.push(`species.json: "${s.id}" lists unknown color "${colorId}"`);
    }
    if (s.marine && s.farmAnimal) problems.push(`species.json: "${s.id}" can't be both a sea pet and a farm animal`);
  }
  for (const { itemId } of config.starterKit) {
    if (!itemsById.has(itemId)) problems.push(`game.json: starterKit has unknown item "${itemId}"`);
  }
  indexById(wheel.prizes, 'wheel.json', problems);
  for (const prize of wheel.prizes) {
    if (prize.kind !== 'item') continue;
    const item = itemsById.get(prize.itemId);
    if (!item) problems.push(`wheel.json: "${prize.id}" gives unknown item "${prize.itemId}"`);
    else if (item.retired) problems.push(`wheel.json: "${prize.id}" gives retired item "${prize.itemId}"`);
  }
  // Each piece belongs to one set at most, so the shop knows which corner to show it in.
  const themeOf = new Map<string, string>();
  for (const pack of themes) {
    for (const itemId of pack.itemIds) {
      const item = itemsById.get(itemId);
      if (!item) problems.push(`themes.json: "${pack.id}" lists unknown item "${itemId}"`);
      else if (!item.buyable || item.retired) problems.push(`themes.json: "${pack.id}" lists "${itemId}", which isn't for sale`);
      else if (item.price === 0) problems.push(`themes.json: "${pack.id}" lists free item "${itemId}"`);
      if (themeOf.has(itemId)) problems.push(`themes.json: "${itemId}" is in both "${themeOf.get(itemId)}" and "${pack.id}"`);
      themeOf.set(itemId, pack.id);
    }
  }
  for (const game of minigames) {
    if (game.kind === 'trivia' && trivia.length < game.questionsPerRound) {
      problems.push(`trivia.json: "${game.id}" asks ${game.questionsPerRound} questions but only ${trivia.length} exist`);
    }
    if (game.kind === 'kitchen') {
      const seen = new Set<string>();
      for (const step of game.steps) {
        for (const o of step.options) {
          if (seen.has(o.id)) problems.push(`minigames.json: "${game.id}" uses option id "${o.id}" twice`);
          seen.add(o.id);
        }
        if (step.pick === 'many' && (step.min > step.max || step.max > step.options.length)) {
          problems.push(`minigames.json: "${game.id}" step "${step.id}" needs min <= max <= its number of options`);
        }
      }
      if (game.ovens && game.ovens.burnSeconds <= game.ovens.bakeSeconds) {
        problems.push(`minigames.json: "${game.id}" ovens.burnSeconds must be more than bakeSeconds`);
      }
    }
  }

  // Fashion Show: themes may only list clothes, and need something for every slot.
  const fashionThemes = new Set<string>();
  for (const theme of fashion.themes) {
    if (fashionThemes.has(theme.id)) problems.push(`fashion.json: theme "${theme.id}" is listed twice`);
    fashionThemes.add(theme.id);
    const slots = new Set<string>();
    for (const itemId of theme.itemIds) {
      const item = itemsById.get(itemId);
      if (!item || item.category !== 'clothing') problems.push(`fashion.json: "${theme.id}" lists "${itemId}", which isn't clothing`);
      else slots.add(item.slot);
    }
    for (const slot of CLOTHING_SLOTS) if (!slots.has(slot)) problems.push(`fashion.json: "${theme.id}" has nothing for the ${slot} slot`);
  }
  for (const model of fashion.npcModels) {
    const sp = speciesById.get(model.speciesId);
    if (!sp) problems.push(`fashion.json: model "${model.name}" is an unknown species "${model.speciesId}"`);
    else if (!colorsById.has(model.colorId) || (sp.colorIds && !sp.colorIds.includes(model.colorId))) {
      problems.push(`fashion.json: model "${model.name}" can't be the color "${model.colorId}"`);
    }
  }
  if (fashion.npcModels.length < fashion.models - 1) problems.push('fashion.json: needs at least models - 1 npcModels to fill a show');
  if (farmField.startRows > farmField.maxRows) problems.push('farmfield.json: startRows must be at most maxRows');
  {
    const garden = gardenRect(farmField.maxRows);
    const first = farmField.land[0]!;
    if (garden.x + garden.w + 1 > first.w - 1 || garden.y + garden.h + 1 > first.h - 1 || FARM_GATE.y + FARM_GATE.h + 1 > first.h) {
      problems.push('farmfield.json: the garden and gate must fit on the first land size');
    }
    farmField.land.forEach((step, i) => {
      const prev = farmField.land[i - 1];
      if (prev && (step.w < prev.w || step.h < prev.h)) problems.push(`farmfield.json: land[${i}] must not be smaller than land[${i - 1}]`);
    });
    const kinds = new Set<string>();
    for (const b of farmField.buildings) {
      if (kinds.has(b.id)) problems.push(`farmfield.json: duplicate building "${b.id}"`);
      kinds.add(b.id);
    }
  }
  if (fashion.runway.goodMs <= fashion.runway.perfectMs) problems.push('fashion.json: runway.goodMs must be more than perfectMs');

  if (problems.length) throw new GameDataError(problems.join('\n'));
  return {
    config,
    colors,
    species,
    items,
    rooms,
    minigames,
    trivia,
    vehicles,
    social,
    wheel,
    health,
    themes,
    homes,
    jobs,
    painting,
    fashion,
    farmField,
    challenges,
    colorsById,
    speciesById,
    itemsById,
    roomsById,
    minigamesById,
    triviaById,
    vehiclesById,
    themesById,
    homesById,
  };
}

let current: GameData | undefined;

export function getGameData(): GameData {
  return (current ??= loadGameData());
}

/** Swap the active data (used by tests to try edge-case configs). */
export function setGameData(data: GameData) {
  current = data;
}
