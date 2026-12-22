// Schemas for the editable balance files in server/data/*.json.
// Strict objects so a typo'd key ("efects") fails loudly at boot instead of being ignored.
import { z } from 'zod';

export const idSchema = z
  .string()
  .regex(/^[a-z0-9_.-]+$/, 'ids may only use lowercase letters, numbers, "_", "." and "-"');

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a #rrggbb color');

export const effectsSchema = z.strictObject({
  hunger: z.number().optional(),
  happiness: z.number().optional(),
  health: z.number().optional(),
});

const statTriple = z.strictObject({
  hunger: z.number().min(0),
  happiness: z.number().min(0),
  health: z.number().min(0),
});

const timezone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'must be an IANA timezone like "America/Chicago"');

export const gameConfigSchema = z.strictObject({
  gameName: z.string().min(1),
  tagline: z.string().default(''),
  currency: z.strictObject({ singular: z.string().min(1), plural: z.string().min(1) }),
  startingCoins: z.number().int().min(0),
  starterKit: z.array(z.strictObject({ itemId: idSchema, quantity: z.number().int().positive() })),
  maxPetsPerUser: z.number().int().positive(),
  /** Admin accounts can have this many pets instead. */
  maxPetsPerAdmin: z.number().int().positive().default(10),
  dailyResetTimezone: timezone,
  stats: z.strictObject({
    max: z.number().positive(),
    startValue: z.number().min(0),
    decayPerHour: statTriple,
    starvingThreshold: z.number().min(0),
    starvingHealthDecayPerHour: z.number().min(0),
    tooFullToEatAt: z.number().min(0),
    moodThresholds: z.strictObject({ sick: z.number(), sad: z.number(), happy: z.number() }),
  }),
  actions: z.strictObject({
    playCooldownMinutes: z.number().min(0),
    restCooldownMinutes: z.number().min(0),
    /** A quick cuddle from the house: small boost, short cooldown. */
    cuddle: z.strictObject({ effects: effectsSchema, cooldownMinutes: z.number().min(0) }),
  }),
  shop: z.strictObject({ maxQuantityPerPurchase: z.number().int().positive() }),
  /** Paid the first time a player opens the game each day (in dailyResetTimezone). */
  loginBonus: z.strictObject({
    /** Day 1, day 2, ... of a streak. After the last day the list starts over. Missing a day resets to day 1. */
    streak: z.array(z.number().int().positive()).min(1).max(31),
    /** Paid once a year on the player's birthday. */
    birthdayCoins: z.number().int().min(0),
  }),
});

export const colorSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1),
  hex: hexColor,
  /** Darker shade used for shading, ears, tail tips. */
  shade: hexColor,
});

export const speciesSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1),
  description: z.string().default(''),
  /** A real fact about the animal, shown on the adopt screen. */
  funFact: z.string().default(''),
  /** Groups breeds on the adopt screen, e.g. "Dog" for Beagle, Corgi, Pug... */
  family: z.string().optional(),
  /** Allowed colors; omit to allow the whole palette. */
  colorIds: z.array(idSchema).optional(),
  /** A ranch animal: lives in a Barnyard as furniture, and can't be adopted as a pet. */
  farmAnimal: z.boolean().optional(),
  /** A sea animal: rolls around in a water ball on land, and swims (and dives home) in the sea. */
  marine: z.boolean().optional(),
});

export const CLOTHING_SLOTS = ['hat', 'shirt', 'shoes'] as const;
export const ITEM_CATEGORIES = ['food', 'toy', 'furniture', 'decor', 'clothing'] as const;
/** floor = stands on the floor grid, wall = hangs on the wall grid, rug = lies flat under floor items. */
export const FURNITURE_PLACEMENTS = ['floor', 'wall', 'rug'] as const;
export const DECOR_SURFACES = ['wall', 'floor'] as const;
/** How a pet looks while using a piece of furniture in the house. */
export const ACTIVITY_POSES = ['sit', 'watch', 'scratch', 'read', 'play', 'eat'] as const;

/**
 * What happens when a pet uses a placed piece of furniture:
 * - boost: small stat boost with a per-pet cooldown (sofa, fish bowl...)
 * - feed / play: opens the food or toy picker (food bowl, toy chest)
 * Beds don't need this; anything with restEffects can be napped on.
 */
export const furnitureActivitySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('boost'),
    label: z.string().min(1),
    effects: effectsSchema,
    cooldownMinutes: z.number().min(0),
    pose: z.enum(ACTIVITY_POSES),
  }),
  z.strictObject({ kind: z.literal('feed'), label: z.string().min(1) }),
  z.strictObject({ kind: z.literal('play'), label: z.string().min(1) }),
]);

const itemBase = {
  id: idSchema,
  name: z.string().min(1),
  description: z.string().default(''),
  price: z.number().int().min(0),
  /** false = can exist (rewards, gifts) but isn't sold in the shop. */
  buyable: z.boolean().default(true),
  /** true = hidden from the shop but still valid for players who own it. Use instead of deleting. */
  retired: z.boolean().default(false),
};

export const itemSchema = z
  .discriminatedUnion('category', [
    z.strictObject({ ...itemBase, category: z.literal('food'), effects: effectsSchema, growMinutes: z.number().int().positive().optional(), produceId: idSchema.optional() }),
    z.strictObject({ ...itemBase, category: z.literal('toy'), effects: effectsSchema }),
    z.strictObject({
      ...itemBase,
      category: z.literal('furniture'),
      placement: z.enum(FURNITURE_PLACEMENTS).default('floor'),
      footprint: z.strictObject({
        w: z.number().int().min(1).max(6),
        h: z.number().int().min(1).max(6),
      }),
      /** Present on beds: the pet can rest on it. */
      restEffects: effectsSchema.optional(),
      /** A floor planter that accepts seed foods. */
      gardenPlot: z.boolean().optional(),
      /** A farm animal for the Barnyard: wanders around and lays `eggId` every `layMinutes`. */
      farmAnimal: z
        .strictObject({
          speciesId: idSchema,
          colorId: idSchema,
          eggId: idSchema,
          layMinutes: z.number().int().positive(),
        })
        .optional(),
      /** A closet: pets can only change clothes while one is placed in your home. */
      closet: z.boolean().optional(),
      /** Something a pet can do with it once it's placed in the house. */
      activity: furnitureActivitySchema.optional(),
    }),
    /** Wallpaper (surface "wall") or flooring (surface "floor") for a room. */
    z.strictObject({ ...itemBase, category: z.literal('decor'), surface: z.enum(DECOR_SURFACES) }),
    z.strictObject({ ...itemBase, category: z.literal('clothing'), slot: z.enum(CLOTHING_SLOTS) }),
  ])
  .refine((item) => item.id.startsWith(`${item.category}.`), {
    message: 'item id must start with its category, e.g. "food.moonberry"',
    path: ['id'],
  });

export const roomTypeSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1),
  description: z.string().default(''),
  cols: z.number().int().min(4).max(16),
  floorRows: z.number().int().min(2).max(8),
  wallRows: z.number().int().min(2).max(4),
});

const minigameBase = {
  id: idSchema,
  name: z.string().min(1),
  description: z.string().default(''),
  /** Most coins one player can earn from this game per day. */
  dailyCap: z.number().int().min(0),
  /** false = finished and playable at /games/<id>, but not placed in town (the Arcade) yet. */
  inTown: z.boolean().default(true),
};

const arcadeFields = {
  /** Length of a timed round (match-3). Omit for games that end on their own (runner). */
  roundSeconds: z.number().positive().optional(),
  coinsPerPoint: z.number().positive(),
  maxCoinsPerRound: z.number().int().min(0),
  /** Anti-cheat: rounds shorter than this, or scores faster than this, are rejected. */
  minSeconds: z.number().min(0),
  maxSeconds: z.number().positive(),
  maxPointsPerSecond: z.number().positive(),
};

/** How a kitchen ingredient is drawn on the pizza or in the cup (client/src/games/kitchen/draw.tsx). */
export const KITCHEN_ART = [
  'spread', 'cheese', 'dots', 'rings', 'leaves', 'chunks', 'strips', 'caps',
  'small', 'medium', 'large', 'fill', 'ice', 'noice', 'slice', 'cherry', 'cream',
] as const;

const kitchenStepSchema = z.strictObject({
  id: idSchema,
  /** What the customer's ticket and the buttons call this step, e.g. "Sauce". */
  label: z.string().min(1),
  /** 'one' = always exactly one option; 'many' = between min and max different options. */
  pick: z.enum(['one', 'many']),
  min: z.number().int().min(0).max(4).default(0),
  max: z.number().int().min(1).max(4).default(1),
  options: z
    .array(z.strictObject({ id: idSchema, name: z.string().min(1), color: hexColor, art: z.enum(KITCHEN_ART) }))
    .min(2)
    .max(8),
});

export const minigameSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...minigameBase, kind: z.literal('match3'), ...arcadeFields }),
  z.strictObject({ ...minigameBase, kind: z.literal('runner'), ...arcadeFields }),
  z.strictObject({ ...minigameBase, kind: z.literal('delivery'), ...arcadeFields }),
  /** Wave Rider: surf a wave, dodge things in the water, spin tricks off the lip. */
  z.strictObject({ ...minigameBase, kind: z.literal('surf'), ...arcadeFields }),
  /** Snowy Slopes: ski or snowboard downhill through flags, over jumps, around trees. */
  z.strictObject({ ...minigameBase, kind: z.literal('snow'), ...arcadeFields }),
  z.strictObject({
    ...minigameBase,
    kind: z.literal('trivia'),
    questionsPerRound: z.number().int().min(1).max(20),
    secondsPerQuestion: z.number().positive(),
    coinsPerCorrect: z.number().int().min(0),
    perfectBonus: z.number().int().min(0),
    maxSeconds: z.number().positive(),
  }),
  z.strictObject({
    ...minigameBase,
    kind: z.literal('soccer'),
    /** Length of a match on the game clock. The clock stops after goals, so a match takes a little longer. */
    matchSeconds: z.number().positive(),
    coinsPerGoal: z.number().int().min(0),
    winBonus: z.number().int().min(0),
    drawBonus: z.number().int().min(0),
    maxCoinsPerRound: z.number().int().min(0),
    /** Anti-cheat: matches shorter than this are rejected. Keep it a bit under matchSeconds. */
    minSeconds: z.number().min(0),
    maxSeconds: z.number().positive(),
    /** Anti-cheat: more goals than this (both sides together, per minute played) are rejected. */
    maxGoalsPerMinute: z.number().positive(),
  }),
  z.strictObject({
    ...minigameBase,
    /** Work a shift at a town shop: make what each customer orders. */
    kind: z.literal('kitchen'),
    /** Which picture to build: a pizza or a soda cup. */
    look: z.enum(['pizza', 'soda']),
    /** A sprite manifest `ui` key for the game card. */
    art: z.string().min(1),
    /** The button that hands the order over, e.g. "Bake & serve". */
    serveLabel: z.string().min(1),
    steps: z.array(kitchenStepSchema).min(1).max(5),
    /** How many customers can have an order open at once (they wait at the pickup spot). */
    maxTickets: z.number().int().min(1).max(4).default(1),
    /** Pizza: what you make goes into an oven. Ready after bakeSeconds, burnt after burnSeconds. */
    ovens: z
      .strictObject({
        count: z.number().int().min(1).max(4),
        bakeSeconds: z.number().positive(),
        burnSeconds: z.number().positive(),
      })
      .optional(),
    roundSeconds: z.number().positive(),
    /** Coins for each order made exactly right. Wrong orders pay nothing. */
    coinsPerOrder: z.number().int().min(0),
    maxCoinsPerRound: z.number().int().min(0),
    /** Anti-cheat: shifts shorter than this, or more orders than this per minute, are rejected. */
    minSeconds: z.number().min(0),
    maxSeconds: z.number().positive(),
    maxOrdersPerMinute: z.number().positive(),
  }),
]);

/** A ride for the park, bought in the garage. */
export const vehicleSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1),
  description: z.string().default(''),
  price: z.number().int().min(0),
  /** Top speed on the town street, compared to walking (3 = three times as fast). */
  speed: z.number().min(1).max(10).default(3),
  /** true = it can fly: on the street, up and down lift it off the road. */
  flies: z.boolean().default(false),
  /** true = no longer sold, but players who own it keep it. */
  retired: z.boolean().default(false),
});

/** One room's box on a home's top-down floor plan, in plan squares (0,0 = top left). */
export const floorPlanRoomSchema = z.strictObject({
  /** rooms.json id. */
  roomTypeId: idSchema,
  x: z.number().int().min(0).max(20),
  y: z.number().int().min(0).max(20),
  w: z.number().int().min(1).max(10),
  h: z.number().int().min(1).max(10),
});

/** A home you can live in (homes.json): the starter apartment, or a house from the Real Estate Office. */
export const homeSchema = z
  .strictObject({
    id: idSchema,
    name: z.string().min(1),
    description: z.string().default(''),
    /** 0 = everyone owns it (the starter apartment must be free). */
    price: z.number().int().min(0),
    /** Sprite manifest `ui` key: how it looks from the street. */
    art: idSchema,
    /** How wide it stands on the town street (street units; the art keeps its shape). Pricier homes are bigger. */
    streetWidth: z.number().int().min(200).max(600).default(300),
    /** Under the sea at Shell Bay: sea pets dive down to it, and it has no house on a Maple Hollow lot. */
    underwater: z.boolean().optional(),
    /** The rooms, in the order the house shows them, each placed on the floor plan. Each type once, no overlaps. */
    rooms: z.array(floorPlanRoomSchema).min(1).max(8),
  })
  // The room types on their own, in order, since most code only needs those.
  .transform((home) => ({ ...home, roomTypeIds: home.rooms.map((r) => r.roomTypeId) }));

/**
 * A room theme (Princess, Jungle...): matching pieces that are also sold together as a set.
 * The set price is the price of the pieces you don't own yet, minus `discountPercent`.
 */
export const themePackSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1),
  description: z.string().default(''),
  discountPercent: z.number().int().min(0).max(90),
  /** The pieces, in the order the shop shows them. The first one stands on display in the shop. */
  itemIds: z.array(idSchema).min(2).max(12),
});

/** Mail limits and the kid-safety filter for anything players write to each other. */
export const socialSchema = z.strictObject({
  mailPerHour: z.number().int().positive(),
  /** Friend requests one player may send per day (stops ask-decline-ask spam). */
  friendRequestsPerDay: z.number().int().positive(),
  /** Gifts one player may send per day. */
  giftsPerDay: z.number().int().positive(),
  /** Most coins one gift can hold. */
  giftMaxCoins: z.number().int().positive(),
  /** Most copies of an item one gift can hold. */
  giftMaxQuantity: z.number().int().positive(),
  /** Most coins one side of a trade can offer. */
  tradeMaxCoins: z.number().int().positive(),
  /** Most different items one side of a trade can offer. */
  tradeMaxItemKinds: z.number().int().positive(),
  /** Most copies of one item one side of a trade can offer. */
  tradeMaxQuantity: z.number().int().positive(),
  /** Lobby chat: longest message, in characters. */
  chatMaxLength: z.number().int().min(10).max(500),
  /** Lobby chat: messages one player may send in any 60 seconds. */
  chatPerMinute: z.number().int().positive(),
  /** Lobby chat: shortest wait between two messages from one player, in seconds. */
  chatMinGapSeconds: z.number().min(0),
  /** Lobby chat: how many recent messages someone sees when they join. Kept in memory only. */
  chatHistorySize: z.number().int().min(1).max(500),
  /** Whole words (and simple plurals like -s, -ed, -ing) that notes may not contain. */
  blockedWords: z.array(z.string().min(2)),
  blockLinks: z.boolean(),
  blockEmails: z.boolean(),
  blockPhoneNumbers: z.boolean(),
});

const chance = z.number().min(0).max(1);

/** Pets getting sick, and the doctor who makes them better. */
export const healthSchema = z.strictObject({
  sickness: z.strictObject({
    /** Chance (0 to 1) that a healthy pet gets sick on a given day. */
    dailyChance: chance,
    /** The chance instead, on days when Health is below `lowHealthBelow`. */
    lowHealthChance: chance,
    lowHealthBelow: z.number().min(0),
    /** Extra Health lost per hour while sick, on top of the normal rate. */
    extraHealthDecayPerHour: z.number().min(0),
  }),
  doctor: z.strictObject({
    /** What a visit costs. Players with fewer Plinks than this are treated for free. */
    price: z.number().int().min(0),
    /** Added to the pet's stats when it's treated. */
    healEffects: effectsSchema,
  }),
});

/**
 * One slice of the daily spin wheel. `weight` is its share of the odds: a prize with weight 20
 * on a wheel whose weights add up to 100 lands 20% of the time. Slices are drawn the same size.
 */
const wheelPrizeBase = { id: idSchema, weight: z.number().int().positive() };

export const wheelPrizeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...wheelPrizeBase, kind: z.literal('coins'), amount: z.number().int().positive() }),
  z.strictObject({
    ...wheelPrizeBase,
    kind: z.literal('item'),
    itemId: idSchema,
    quantity: z.number().int().min(1).max(99).default(1),
  }),
]);

export const wheelSchema = z.strictObject({
  /** Hours between spins, counted from the last spin. */
  cooldownHours: z.number().positive(),
  prizes: z.array(wheelPrizeSchema).min(2).max(12),
});

/** A job a pet can work at the Job Office. Pay and tiredness are applied when you pick it up. */
export const jobSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  /** How long the shift lasts. */
  minutes: z.number().int().positive().max(24 * 60),
  /** Plinks paid when the pet comes home. */
  pay: z.number().int().positive(),
  /** Added to the pet's stats when it comes home (usually negative: work is tiring). */
  effects: effectsSchema,
});

export const jobsSchema = z.strictObject({
  /** Shifts each player can start per day (all pets together), in the game's reset timezone. */
  shiftsPerDay: z.number().int().positive(),
  /** Pets with Hunger or Happiness below this are too tired to start a shift. */
  tooTiredBelow: z.number().min(0),
  jobs: z.array(jobSchema).min(1),
});

const challengeBase = {
  id: idSchema,
  label: z.string().min(1),
  description: z.string().min(1),
  target: z.number().int().positive(),
  bonusCoins: z.number().int().min(0),
};

/** A daily challenge. A random few of the pool are picked each day (challenges.ts, server-side). */
export const challengeSchema = z.discriminatedUnion('metric', [
  /** Finish this many minigame rounds today (any games). */
  z.strictObject({ ...challengeBase, metric: z.literal('rounds_played') }),
  /** Earn this many coins today, from anything. */
  z.strictObject({ ...challengeBase, metric: z.literal('coins_earned') }),
  /** Collect pay from this many job shifts today. */
  z.strictObject({ ...challengeBase, metric: z.literal('job_shifts') }),
  /** Finish this many rounds of one specific minigame today. */
  z.strictObject({ ...challengeBase, metric: z.literal('game_rounds'), gameId: idSchema }),
]);

export const challengesSchema = z.array(challengeSchema).min(1);

export const triviaQuestionSchema = z
  .strictObject({
    id: idSchema,
    question: z.string().min(1),
    choices: z.array(z.string().min(1)).min(2).max(6),
    /** Index into choices of the right answer. */
    answer: z.number().int().min(0),
    fact: z.string().default(''),
  })
  .refine((q) => q.answer < q.choices.length, { message: 'answer must point at one of the choices', path: ['answer'] });

/** The Park easel: a group painting game from a prompt, then everyone votes. */
export const paintingSchema = z
  .strictObject({
    minPlayers: z.number().int().min(2),
    maxPlayers: z.number().int().max(8),
    paintSeconds: z.number().int().min(15).max(600),
    voteSeconds: z.number().int().min(5).max(120),
    /** How long the winners stay on screen before the easel is free again. */
    resultsSeconds: z.number().int().min(3).max(60),
    /** Coins for everyone whose painting has at least `minStrokesForReward` strokes. */
    coinsForPainting: z.number().int().min(0),
    /** Extra coins for the painting(s) with the most votes. Ties all get it. */
    winnerBonus: z.number().int().min(0),
    minStrokesForReward: z.number().int().min(1),
    /** Most coins one player can earn from the easel per day. */
    dailyCap: z.number().int().min(0),
    /** Canvas size in paint units; strokes are sent as whole numbers inside it. */
    canvasWidth: z.number().int().min(100).max(1000),
    canvasHeight: z.number().int().min(100).max(1000),
    /** The paints. The first one is the canvas color (painting with it works like an eraser). */
    palette: z.array(hexColor).min(4).max(24),
    /** Brush widths in paint units. */
    brushSizes: z.array(z.number().int().min(1).max(80)).min(1).max(6),
    maxStrokes: z.number().int().min(10),
    /** Most points in one stroke message (the client splits longer strokes). */
    maxPointsPerStroke: z.number().int().min(10).max(300),
    /** Most points in a whole painting, so the voting gallery stays small. */
    maxPointsPerPainting: z.number().int().min(100),
    /** Fewest milliseconds between two strokes from one painter. */
    minStrokeGapMs: z.number().int().min(0),
    prompts: z.array(z.string().min(3).max(80)).min(2),
  })
  .refine((p) => p.maxPlayers >= p.minPlayers, { message: 'maxPlayers must be at least minPlayers', path: ['maxPlayers'] });

export type GameConfig = z.infer<typeof gameConfigSchema>;
export type Color = z.infer<typeof colorSchema>;
export type Species = z.infer<typeof speciesSchema>;
export type Item = z.infer<typeof itemSchema>;
export type ItemCategory = Item['category'];
export type ClothingSlot = (typeof CLOTHING_SLOTS)[number];
export type FoodItem = Extract<Item, { category: 'food' }>;
export type ToyItem = Extract<Item, { category: 'toy' }>;
export type FurnitureItem = Extract<Item, { category: 'furniture' }>;
export type DecorItem = Extract<Item, { category: 'decor' }>;
export type ClothingItem = Extract<Item, { category: 'clothing' }>;
export type FurnitureActivity = z.infer<typeof furnitureActivitySchema>;
export type ActivityPose = (typeof ACTIVITY_POSES)[number];
export type RoomType = z.infer<typeof roomTypeSchema>;
export type Minigame = z.infer<typeof minigameSchema>;
export type ArcadeMinigame = Extract<Minigame, { kind: 'match3' | 'runner' | 'delivery' | 'surf' | 'snow' }>;
export type TriviaMinigame = Extract<Minigame, { kind: 'trivia' }>;
export type SoccerMinigame = Extract<Minigame, { kind: 'soccer' }>;
export type KitchenMinigame = Extract<Minigame, { kind: 'kitchen' }>;
export type KitchenStep = KitchenMinigame['steps'][number];
export type KitchenArt = (typeof KITCHEN_ART)[number];
export type TriviaQuestion = z.infer<typeof triviaQuestionSchema>;
export type Vehicle = z.infer<typeof vehicleSchema>;
export type Home = z.infer<typeof homeSchema>;
export type FloorPlanRoom = z.infer<typeof floorPlanRoomSchema>;
export type ThemePack = z.infer<typeof themePackSchema>;
export type SocialConfig = z.infer<typeof socialSchema>;
export type WheelConfig = z.infer<typeof wheelSchema>;
export type HealthConfig = z.infer<typeof healthSchema>;
export type WheelPrize = z.infer<typeof wheelPrizeSchema>;
export type Job = z.infer<typeof jobSchema>;
export type JobsConfig = z.infer<typeof jobsSchema>;
export type PaintingConfig = z.infer<typeof paintingSchema>;
export type Challenge = z.infer<typeof challengeSchema>;

/** Runway moves: left foot, right foot, strike a pose, turn around. */
export const RUNWAY_MOVES = ['L', 'R', 'P', 'T'] as const;
export type RunwayMove = (typeof RUNWAY_MOVES)[number];

/** The Fashion Show (fashion.json): dress up for a theme, walk the runway, the judges score it. */
export const fashionSchema = z.strictObject({
  /** Real players in one show; NPC models fill the rest of the line-up. */
  maxPlayers: z.number().int().min(1).max(8),
  /** How many models walk in every show (players + NPCs). */
  models: z.number().int().min(2).max(8),
  /** Waiting for more players after the first one walks in (the first player can start sooner). */
  lobbySeconds: z.number().int().min(5).max(180),
  dressSeconds: z.number().int().min(15).max(300),
  runwaySeconds: z.number().int().min(15).max(120),
  resultsSeconds: z.number().int().min(5).max(90),
  judging: z.strictObject({
    /** For each piece that fits the theme. */
    onTheme: z.number().int().min(0),
    /** For each piece that doesn't (you still dressed up!). */
    offTheme: z.number().int().min(0),
    /** Wearing a hat, a top and shoes. */
    fullOutfit: z.number().int().min(0),
    /** All three pieces fit the theme. */
    perfectTheme: z.number().int().min(0),
  }),
  runway: z.strictObject({
    bpm: z.number().int().min(60).max(160),
    /** Count-in beats before the first step. */
    leadBeats: z.number().int().min(1).max(8),
    /** One move per beat. */
    steps: z.array(z.enum(RUNWAY_MOVES)).min(4).max(40),
    perfectMs: z.number().int().min(20).max(300),
    goodMs: z.number().int().min(40).max(400),
    perfectPoints: z.number().int().min(0),
    goodPoints: z.number().int().min(0),
    /** The pose counts this many times over. */
    poseMultiplier: z.number().int().min(1).max(5),
    /** Every beat hit, no slips. */
    flawlessBonus: z.number().int().min(0),
    /** Taken off for a key pressed on no beat at all. */
    stumblePenalty: z.number().int().min(0),
  }),
  /** Coins by finishing place (1st, 2nd, ...); places past the end get the last amount. */
  placeCoins: z.array(z.number().int().min(0)).min(1).max(8),
  dailyCap: z.number().int().min(0),
  npcModels: z
    .array(
      z.strictObject({
        name: z.string().min(2).max(24),
        speciesId: idSchema,
        colorId: idSchema,
        /** 0..1: how often they pick pieces that fit the theme, and how well they walk. */
        skill: z.number().min(0).max(1),
      }),
    )
    .min(1),
  themes: z
    .array(
      z.strictObject({
        id: idSchema,
        name: z.string().min(2).max(40),
        prompt: z.string().min(5).max(160),
        /** Clothes that fit this theme. Needs at least one hat, top and pair of shoes. */
        itemIds: z.array(idSchema).min(3),
      }),
    )
    .min(2),
});
export type FashionConfig = z.infer<typeof fashionSchema>;

/** The farm field (farmfield.json): a plot in Sunny Acres with rows you plant, water and harvest. */
export const farmFieldSchema = z.strictObject({
  plotPrice: z.number().int().min(0),
  /** Row spots that come with the plot. */
  startRows: z.number().int().min(1).max(20),
  maxRows: z.number().int().min(1).max(20),
  /** Price of each extra row spot. */
  rowPrice: z.number().int().min(0),
  /** Seeds one row takes (all the same kind). */
  seedsPerRow: z.number().int().min(1).max(20),
  /** Crops one row gives at harvest. */
  harvestPerRow: z.number().int().min(1).max(50),
  /** Wet minutes a row needs to be ready. */
  growMinutes: z.number().int().min(1),
  /** How long one watering keeps a row wet (growing). */
  wetMinutes: z.number().int().min(1),
  /** Land sizes in grid cells: the plot starts at land[0] (its price is ignored); each next one is bought. */
  land: z
    .array(z.strictObject({ w: z.number().int().min(24).max(60), h: z.number().int().min(18).max(60), price: z.number().int().min(0) }))
    .min(1)
    .max(8),
  /** Things to build: a pen or barn with capacity > 0 is a home for that many Puffhens. */
  buildings: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-z][a-z0-9_]*$/),
        name: z.string().min(1),
        description: z.string().min(1),
        price: z.number().int().min(0),
        /** Footprint in grid cells. */
        w: z.number().int().min(1).max(10),
        h: z.number().int().min(1).max(10),
        capacity: z.number().int().min(0).max(12),
        /** How many of these one farm can have. */
        max: z.number().int().min(1).max(20),
      }),
    )
    .min(1),
});
export type FarmFieldConfig = z.infer<typeof farmFieldSchema>;
