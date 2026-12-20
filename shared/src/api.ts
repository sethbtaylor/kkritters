// Request schemas (validated on the server, reused for client-side form hints)
// and the response shapes both sides agree on.
import { z } from 'zod';
import type { SoccerClientEvents, SoccerServerEvents } from './soccer.ts';
import {
  CLOTHING_SLOTS,
  type ClothingSlot,
  type Color,
  type FarmFieldConfig,
  type GameConfig,
  type HealthConfig,
  type Home,
  type Item,
  type JobsConfig,
  type Minigame,
  type RoomType,
  type RunwayMove,
  type Species,
  type ThemePack,
  type Vehicle,
  type WheelPrize,
} from './config-schema.ts';
import type { Mood, PetStats } from './stats.ts';

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Usernames need at least 3 characters')
  .max(20, 'Usernames can be at most 20 characters')
  .regex(/^[A-Za-z0-9_]+$/, 'Use letters, numbers and _ only');

export const passwordSchema = z
  .string()
  .min(8, 'Passwords need at least 8 characters')
  .max(72, 'Passwords can be at most 72 characters');

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Month and day only (no year). Feb 29 is allowed; it's celebrated on Feb 28 in other years. */
export const birthdaySchema = z
  .object({
    month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31),
  })
  .refine((b) => b.day <= DAYS_IN_MONTH[b.month - 1]!, { message: "That month doesn't have that many days", path: ['day'] });

export const registerSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  inviteCode: z.string().trim().min(1, 'An invite code is required').max(40),
  /** Asked for on the sign-up form; optional here so older clients and scripts still work. */
  birthday: birthdaySchema.optional(),
});

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(40),
  password: z.string().min(1).max(200),
});

export const petNameSchema = z
  .string()
  .trim()
  .min(1, 'Give your pet a name')
  .max(20, 'Names can be at most 20 characters')
  .regex(/^[\p{L}\p{N} '-]+$/u, "Letters, numbers, spaces, ' and - only");

export const adoptSchema = z.object({
  name: petNameSchema,
  speciesId: z.string().min(1).max(60),
  colorId: z.string().min(1).max(60),
});

export const petActionSchema = z.object({ itemId: z.string().min(1).max(80) });

export const buySchema = z.object({
  itemId: z.string().min(1).max(80),
  quantity: z.number().int().min(1).max(999),
});

export const wearSchema = z.object({ itemId: z.string().min(1).max(80) });
export const petActivitySchema = z.object({ itemId: z.string().min(1).max(80) });
export const takeOffSchema = z.object({ slot: z.enum(CLOTHING_SLOTS) });

export const plantCropSchema = z.object({ x: z.number().int().min(0).max(64), y: z.number().int().min(0).max(64), seedId: z.string().min(1).max(80) });
export const gardenSpotSchema = z.object({ x: z.number().int().min(0).max(64), y: z.number().int().min(0).max(64) });
export const moveHomeSchema = z.object({ homeId: z.string().min(1).max(60) });
export const startJobSchema = z.object({ jobId: z.string().min(1).max(60) });

export const MAX_PLACEMENTS_PER_ROOM = 80;

export const saveRoomSchema = z.object({
  wallpaperId: z.string().min(1).max(80).nullable(),
  floorId: z.string().min(1).max(80).nullable(),
  placements: z
    .array(
      z.object({
        itemId: z.string().min(1).max(80),
        x: z.number().int().min(0).max(64),
        y: z.number().int().min(0).max(64),
        rotation: z.number().int(),
      }),
    )
    .max(MAX_PLACEMENTS_PER_ROOM, `A room can hold at most ${MAX_PLACEMENTS_PER_ROOM} things.`),
  /** Where each door sits along its wall (room on the other side -> cell). Left out: keep the current spots. */
  doors: z.record(z.string().min(1).max(60), z.number().int().min(0).max(64)).optional(),
});

export const finishGameSchema = z.object({
  sessionId: z.string().min(1).max(60),
  /** Points, or for soccer the goals you scored. */
  score: z.number().int().min(0).max(10_000_000).optional(),
  /** Soccer only: goals the computer scored. */
  conceded: z.number().int().min(0).max(1000).optional(),
  /**
   * Kitchen only: what you handed customer N (option ids), at position N; null = never served
   * (or burnt / not baked). The server re-makes the orders from the seed and checks them.
   */
  served: z.array(z.array(z.string().max(40)).max(20).nullable()).max(300).optional(),
});

export const triviaAnswerSchema = z.object({
  sessionId: z.string().min(1).max(60),
  index: z.number().int().min(0).max(50),
  /** -1 = ran out of time. */
  choice: z.number().int().min(-1).max(10),
});

export type RegisterRequest = z.infer<typeof registerSchema>;
export type LoginRequest = z.infer<typeof loginSchema>;
export type AdoptRequest = z.infer<typeof adoptSchema>;
export type PetActionRequest = z.infer<typeof petActionSchema>;
export type BuyRequest = z.infer<typeof buySchema>;
export type SaveRoomRequest = z.infer<typeof saveRoomSchema>;
export type FinishGameRequest = z.infer<typeof finishGameSchema>;
export type TriviaAnswerRequest = z.infer<typeof triviaAnswerSchema>;

export interface UserDTO {
  id: string;
  username: string;
  displayName: string;
  coins: number;
  isAdmin: boolean;
  /** null until the player sets it (it can only be set once). */
  birthday: Birthday | null;
}

export type Birthday = z.infer<typeof birthdaySchema>;

/** What POST /api/bonus/claim paid out just now (nothing if it was already collected today). */
export interface BonusClaimResponse {
  /** Today's daily bonus, if it was paid by this call. */
  daily: { amount: number; streak: number } | null;
  /** The birthday bonus, if it was paid by this call. */
  birthday: { amount: number } | null;
  /** What tomorrow's daily bonus will be if the streak continues. */
  tomorrow: number;
  coins: number;
  user: UserDTO;
}

export interface PetDTO {
  id: string;
  name: string;
  speciesId: string;
  colorId: string;
  /** Stats computed by the server at `asOf`. */
  stats: PetStats;
  mood: Mood;
  /** Needs the doctor. Health drops faster until then. */
  sick: boolean;
  asOf: string;
  playReadyAt: string | null;
  restReadyAt: string | null;
  /** Clothing item id worn in each slot. */
  outfit: Partial<Record<ClothingSlot, string>>;
  /** House activities still cooling down: furniture item id (or "cuddle") -> ready time. */
  activityReadyAt: Record<string, string>;
  /** The shift this pet is working (jobs.json), or null when it's home. */
  job: PetJobDTO | null;
  createdAt: string;
}

export interface PetJobDTO {
  jobId: string;
  startedAt: string;
  endsAt: string;
  pay: number;
}

/** The Job Office: how many shifts are left today (all pets together). */
export interface JobsDTO {
  shiftsUsed: number;
  shiftsPerDay: number;
}

export interface CollectPayResponse {
  pet: PetDTO;
  earned: number;
  coins: number;
  jobs: JobsDTO;
}

export interface InventoryEntryDTO {
  itemId: string;
  /** Total owned. */
  quantity: number;
  /** How many are placed in rooms, applied as wallpaper/floor, or worn. */
  inUse: number;
}

export interface CatalogDTO {
  game: GameConfig;
  species: Species[];
  colors: Color[];
  items: Item[];
  rooms: RoomType[];
  minigames: Minigame[];
  vehicles: Vehicle[];
  health: HealthConfig;
  themes: ThemePack[];
  homes: Home[];
  jobs: JobsConfig;
}

export interface TreatResponse {
  pet: PetDTO;
  /** What the visit cost (0 when it was free). */
  charged: number;
  coins: number;
}

export interface PlacementDTO {
  itemId: string;
  x: number;
  y: number;
  rotation: number;
}

export interface RoomDTO {
  id: string;
  roomTypeId: string;
  wallpaperId: string | null;
  floorId: string | null;
  placements: PlacementDTO[];
  crops: GardenCropDTO[];
  /** One per farm animal in a Barnyard: its next egg is ready `layMinutes` after `since`. */
  nests: FarmNestDTO[];
  /** Door spots the player picked (see doors.ts); doors not listed use the default spread. */
  doors: Record<string, number>;
}

export interface GardenCropDTO { x: number; y: number; seedId: string; plantedAt: string; }

export interface FarmNestDTO { x: number; y: number; since: string; }

export interface HouseDTO {
  /** The home the player lives in (homes.json id). */
  homeId: string;
  /** Homes they can move into for free: the free ones plus the ones they bought. */
  ownedHomes: string[];
  /** The rooms of the current home, in homes.json order. */
  rooms: RoomDTO[];
}

/** Everyone starts here (the User.homeId default); homes.json must keep it free. */
export const STARTER_HOME = 'apartment';

/** The room type (rooms.json) where you pick your ride. Homes without one use the parking spot on the street. */
export const GARAGE_ROOM = 'garage';

/** After buying a home or moving. Moving packs every room's furniture back into the bag. */
export interface MoveHomeResponse {
  homeId: string;
  ownedHomes: string[];
  coins: number;
}

export const sendMailSchema = z.object({
  to: usernameSchema,
  subject: z.string().trim().min(1, 'Add a subject').max(60, 'Subjects can be at most 60 characters'),
  body: z.string().trim().min(1, 'Write a message').max(1000, 'Notes can be at most 1000 characters'),
});
export type SendMailRequest = z.infer<typeof sendMailSchema>;

export interface MailDTO {
  id: string;
  direction: 'inbox' | 'sent';
  from: string;
  to: string;
  subject: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface MailboxDTO {
  messages: MailDTO[];
  unread: number;
}

export const chooseVehicleSchema = z.object({ vehicleId: z.string().min(1).max(60).nullable() });

export interface GarageDTO {
  /** Vehicle ids the player owns. */
  vehicles: string[];
  activeVehicle: string | null;
  coins: number;
}

export type WheelPrizeDTO = WheelPrize & {
  /** Chance of landing on this slice, in percent. */
  chance: number;
};

export interface WheelDTO {
  /** In wheel order, clockwise from the top. */
  prizes: WheelPrizeDTO[];
  cooldownHours: number;
  /** When the next spin is allowed; null = right now. */
  nextSpinAt: string | null;
  /** Server time when this was sent, for countdowns. */
  asOf: string;
  /** What the last spin won, if that prize is still on the wheel. */
  lastPrizeId: string | null;
}

export interface SpinResponse extends WheelDTO {
  /** The prize the server picked. The wheel animates to land on it. */
  prizeId: string;
  /** New balance. */
  coins: number;
}

/** You and another player: 'sent' = you asked them, 'received' = they asked you. */
export type FriendStatus = 'none' | 'sent' | 'received' | 'friends';

export interface ParkPlayerDTO {
  id: string;
  displayName: string;
  petCount: number;
  vehicleId: string | null;
  /** First pet, shown riding in the vehicle. */
  pet: Pick<PetDTO, 'speciesId' | 'colorId' | 'outfit'> | null;
  friend: FriendStatus;
}

/** One house on the neighborhood streets. Lots go in sign-up order, so everyone sees the same street. */
export interface NeighborHomeDTO {
  userId: string;
  displayName: string;
  /** data/homes.json id: which house picture stands on the lot. */
  homeId: string;
}

export interface FriendsDTO {
  friends: ParkPlayerDTO[];
  /** Requests waiting for your answer. */
  incoming: ParkPlayerDTO[];
  /** Requests you sent that haven't been answered yet. */
  outgoing: ParkPlayerDTO[];
}

export interface FriendActionResponse {
  friend: FriendStatus;
}

export const sendGiftSchema = z
  .object({
    /** The friend's user id. */
    to: z.string().min(1).max(60),
    coins: z.number().int().min(0).default(0),
    itemId: z.string().min(1).max(60).nullable().default(null),
    quantity: z.number().int().min(0).default(0),
    note: z.string().trim().max(200, 'Gift notes can be at most 200 characters').default(''),
  })
  .refine((g) => g.coins > 0 || (g.itemId !== null && g.quantity > 0), { message: 'Put some coins or an item in the gift' })
  .refine((g) => (g.itemId === null) === (g.quantity === 0), { message: 'Pick how many of the item to give' });
export type SendGiftRequest = z.input<typeof sendGiftSchema>;
export type SendGiftInput = z.output<typeof sendGiftSchema>;

export interface GiftDTO {
  id: string;
  direction: 'received' | 'sent';
  /** The other player's display name. */
  from: string;
  to: string;
  /** What's inside. Hidden (0 / null) on a received gift until it's opened. */
  coins: number;
  itemId: string | null;
  quantity: number;
  note: string;
  opened: boolean;
  createdAt: string;
}

export interface GiftsDTO {
  gifts: GiftDTO[];
  /** Received gifts still wrapped. */
  unopened: number;
  /** Gifts you can still send today. */
  sendsLeftToday: number;
  maxCoins: number;
  maxQuantity: number;
}

/** After sending or opening a gift. */
export interface GiftResponse {
  gift: GiftDTO;
  /** New balance. */
  coins: number;
}

export const startTradeSchema = z.object({
  /** The friend's user id. */
  with: z.string().min(1).max(60),
});
export type StartTradeInput = z.infer<typeof startTradeSchema>;

export const tradeOfferSchema = z.object({
  coins: z.number().int().min(0).default(0),
  items: z
    .array(z.object({ itemId: z.string().min(1).max(60), quantity: z.number().int().min(1) }))
    .max(50)
    .default([])
    .refine((items) => new Set(items.map((i) => i.itemId)).size === items.length, { message: 'List each item once' }),
});
export type TradeOfferRequest = z.input<typeof tradeOfferSchema>;
export type TradeOfferInput = z.output<typeof tradeOfferSchema>;

export const confirmTradeSchema = z.object({
  /** The trade version you looked at. If either offer changed since, the confirm is refused. */
  version: z.number().int().min(0),
});
export type ConfirmTradeInput = z.infer<typeof confirmTradeSchema>;

export interface TradeSideDTO {
  userId: string;
  displayName: string;
  coins: number;
  items: { itemId: string; quantity: number }[];
  confirmed: boolean;
}

export interface TradeDTO {
  id: string;
  status: 'open' | 'done' | 'cancelled';
  /** Goes up every time either offer changes. Send it back when you confirm. */
  version: number;
  me: TradeSideDTO;
  them: TradeSideDTO;
  /** Open, you haven't confirmed, and they changed something or confirmed. */
  waitingOnYou: boolean;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export interface TradesDTO {
  open: TradeDTO[];
  /** Recently finished or cancelled trades. */
  recent: TradeDTO[];
  /** Open trades waiting on you (nav badge). */
  waitingOnYou: number;
  maxCoins: number;
  maxItemKinds: number;
  maxQuantity: number;
}

export interface TradeResponse {
  trade: TradeDTO;
  /** Your balance afterwards. */
  coins: number;
}

export interface VisitHomeDTO extends HouseDTO {
  player: ParkPlayerDTO;
  pets: PetDTO[];
}

export interface GameProgressDTO {
  id: string;
  earnedToday: number;
  dailyCap: number;
}

export interface GamesDTO {
  games: GameProgressDTO[];
}

export interface ChallengeDTO {
  id: string;
  label: string;
  description: string;
  target: number;
  progress: number;
  bonusCoins: number;
  done: boolean;
}

export interface ChallengesDTO {
  challenges: ChallengeDTO[];
}

export interface TriviaQuestionDTO {
  question: string;
  choices: string[];
}

export interface StartGameResponse {
  sessionId: string;
  seed: number;
  /** Trivia only. Answers are never sent ahead of time. */
  questions?: TriviaQuestionDTO[];
}

export interface TriviaAnswerResponse {
  correct: boolean;
  correctChoice: number;
  fact: string;
}

export interface FinishGameResponse {
  /** Plinks added by this round (after the daily cap). */
  earned: number;
  /** New balance. */
  coins: number;
  earnedToday: number;
  dailyCap: number;
  /** True when the daily cap cut the reward short. */
  capped: boolean;
  score: number;
}

export interface BuyResponse {
  coins: number;
  itemId: string;
  /** Total owned after the purchase. */
  quantity: number;
}

export interface BuyPackResponse {
  coins: number;
  packId: string;
  /** What the set cost. */
  paid: number;
  /** The pieces that were added, with the total owned of each after the purchase. */
  items: { itemId: string; quantity: number }[];
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

// ---- Lobby chat (Socket.io) ----

export interface ChatMessageDTO {
  id: string;
  userId: string;
  displayName: string;
  text: string;
  /** ISO time the server got it. */
  sentAt: string;
}

export interface ChatPersonDTO {
  id: string;
  displayName: string;
}

/** What the server tells you when you join: recent messages and who is here. */
export interface ChatWelcomeDTO {
  messages: ChatMessageDTO[];
  online: ChatPersonDTO[];
  maxLength: number;
}

export type ChatSendResult = { ok: true } | { ok: false; message: string };

/** The town street, or a place's id (park, arcade, treats...). Players only see others in the same area. */
export const STREET_AREA = 'street';
/** The new big world map (test page /world). Positions there are world pixels, not cells. */
export const WORLD_AREA = 'world';
/** World map size in pixels (client public/assets/world/world.json). */
export const WORLD_SIZE = { w: 12288, h: 7168 };

/**
 * Where your pet is, in cells: of the room inside a place, or of the town map (client
 * town/map.ts) on the street, where `alt` is how high a flying ride is.
 */
export interface TownSpot {
  x: number;
  y: number;
  facing: 1 | -1;
  moving: boolean;
  /** On the street: the ride you're driving, if any. */
  rideId?: string | null;
  alt?: number;
  /** On the street: which Ferris wheel seat you're riding in, if any. */
  seat?: number | null;
}

/** Someone walking (or driving) around town right now. Pet and ride come from the server, not the walker. */
export interface TownWalkerDTO extends TownSpot {
  userId: string;
  displayName: string;
  area: string;
  pet: { speciesId: string; colorId: string; outfit: Partial<Record<ClothingSlot, string>> };
  rideId: string | null;
}

export interface ChatServerEvents extends SoccerServerEvents {
  'chat:welcome': (welcome: ChatWelcomeDTO) => void;
  'chat:message': (message: ChatMessageDTO) => void;
  'chat:online': (online: ChatPersonDTO[]) => void;
  /** Everyone already in the area you just walked into. */
  'town:walkers': (area: string, walkers: TownWalkerDTO[]) => void;
  'town:walker': (walker: TownWalkerDTO) => void;
  'town:gone': (userId: string) => void;
}

export interface ChatClientEvents extends SoccerClientEvents {
  'chat:send': (text: unknown, reply: (result: ChatSendResult) => void) => void;
  /** Your pet moved: { area, petId, x, y, facing, moving, rideId?, alt? }. */
  'town:move': (move: unknown) => void;
  /** You left town (went home, to a game...). */
  'town:leave': () => void;
}

// ---- Park easel: group painting (Socket.io namespace /paint) ----

/** One brush stroke: palette index, brush size index, and points as flat [x0, y0, x1, y1, ...]. */
export interface PaintStroke {
  c: number;
  s: number;
  p: number[];
}

export type PaintPhase = 'lobby' | 'painting' | 'voting' | 'results';

export interface PaintPlayerDTO {
  id: string;
  displayName: string;
  host: boolean;
  /** Painting: pressed "I'm done". Voting: has voted. */
  ready: boolean;
}

/** A painting in the voting gallery. Who painted it stays secret until the results. */
export interface PaintEntryDTO {
  id: string;
  mine: boolean;
  /** Results only. */
  artist?: string;
  votes?: number;
  winner?: boolean;
}

export interface PaintRewardDTO {
  earned: number;
  /** Hit the daily cap, so you got less than the round was worth. */
  capped: boolean;
  coins: number;
}

export interface PaintStateDTO {
  phase: PaintPhase;
  roundId: string | null;
  players: PaintPlayerDTO[];
  /** You are in this round (or waiting in the lobby). */
  joined: boolean;
  prompt: string | null;
  /** ISO time the current phase ends (painting, voting, results). */
  endsAt: string | null;
  /** The server's clock, so a timer on a computer with the wrong time still counts right. */
  serverNow: string;
  entries: PaintEntryDTO[];
  myVote: string | null;
  /** Painting only: your strokes so far, so a reload doesn't lose them. */
  myStrokes?: PaintStroke[];
  myReward: PaintRewardDTO | null;
  /** Results: why nobody won, if so. */
  note?: string;
}

/** Everything the easel game needs to know about the rules (from painting.json). */
export interface PaintRulesDTO {
  minPlayers: number;
  maxPlayers: number;
  paintSeconds: number;
  voteSeconds: number;
  canvasWidth: number;
  canvasHeight: number;
  palette: string[];
  brushSizes: number[];
  maxStrokes: number;
  maxPointsPerStroke: number;
  coinsForPainting: number;
  winnerBonus: number;
  dailyCap: number;
  minStrokesForReward: number;
}

/** The paintings of this round, sent once when voting starts (and to anyone who joins later). */
export interface PaintGalleryDTO {
  roundId: string;
  paintings: { id: string; strokes: PaintStroke[] }[];
}

export type PaintResult = { ok: true } | { ok: false; message: string };

export interface PaintServerEvents {
  'paint:rules': (rules: PaintRulesDTO) => void;
  'paint:state': (state: PaintStateDTO) => void;
  'paint:gallery': (gallery: PaintGalleryDTO) => void;
}

export interface PaintClientEvents {
  'paint:join': (reply: (result: PaintResult) => void) => void;
  'paint:leave': (reply: (result: PaintResult) => void) => void;
  'paint:start': (reply: (result: PaintResult) => void) => void;
  'paint:stroke': (stroke: unknown, reply: (result: PaintResult) => void) => void;
  'paint:undo': (reply: (result: PaintResult) => void) => void;
  'paint:clear': (reply: (result: PaintResult) => void) => void;
  'paint:done': (reply: (result: PaintResult) => void) => void;
  'paint:vote': (entryId: unknown, reply: (result: PaintResult) => void) => void;
}

// ---- Fashion Show (Socket.io namespace /fashion) ----

export type FashionPhase = 'lobby' | 'dressing' | 'runway' | 'results';
export type FashionOutfit = Partial<Record<ClothingSlot, string>>;
/** One key press on the runway: which move, and when (ms after your walk started). */
export interface RunwayTap {
  k: RunwayMove;
  t: number;
}

export interface FashionModelDTO {
  id: string;
  displayName: string;
  npc: boolean;
  speciesId: string;
  colorId: string;
  /** Dressing: ready. Runway: walked. */
  ready: boolean;
  /** Shown from the runway on (a secret while everyone dresses). */
  outfit?: FashionOutfit;
  /** Results only. */
  outfitScore?: number;
  runwayScore?: number;
  total?: number;
  place?: number;
  /** What the judges said. */
  comments?: string[];
}

export interface FashionRewardDTO {
  place: number;
  earned: number;
  capped: boolean;
  coins: number;
}

export interface FashionStateDTO {
  phase: FashionPhase;
  showId: string | null;
  /** Revealed when dressing starts. */
  theme: { name: string; prompt: string } | null;
  /** ISO time the current phase ends (null: the lobby is waiting for someone). */
  endsAt: string | null;
  serverNow: string;
  models: FashionModelDTO[];
  joined: boolean;
  /** You're the first in line: you can start the show early. */
  host: boolean;
  myOutfit: FashionOutfit;
  myWalkDone: boolean;
  myReward: FashionRewardDTO | null;
  note?: string;
}

export interface FashionRulesDTO {
  maxPlayers: number;
  models: number;
  dressSeconds: number;
  runwaySeconds: number;
  bpm: number;
  leadBeats: number;
  steps: RunwayMove[];
  perfectMs: number;
  goodMs: number;
  placeCoins: number[];
  dailyCap: number;
}

export type FashionResult = { ok: true } | { ok: false; message: string };

export interface FashionServerEvents {
  'fashion:rules': (rules: FashionRulesDTO) => void;
  'fashion:state': (state: FashionStateDTO) => void;
}

export interface FashionClientEvents {
  'fashion:join': (petId: unknown, reply: (result: FashionResult) => void) => void;
  'fashion:leave': (reply: (result: FashionResult) => void) => void;
  'fashion:start': (reply: (result: FashionResult) => void) => void;
  'fashion:dress': (outfit: unknown, reply: (result: FashionResult) => void) => void;
  'fashion:ready': (reply: (result: FashionResult) => void) => void;
  'fashion:walk': (taps: unknown, reply: (result: FashionResult) => void) => void;
}

// ---- Farm field (Sunny Acres) ----

export interface FarmRowDTO {
  slot: number;
  /** null: tilled and waiting for seeds. */
  seedId: string | null;
  /** Wet minutes grown so far (counts up only while wet). */
  grownMs: number;
  /** ISO: wet (growing) until then; null or past = dry, paused. */
  wetUntil: string | null;
  ready: boolean;
}

export interface FarmAnimalDTO {
  id: string;
  /** An items.json farm animal (a Puffhen). */
  itemId: string;
  /** ISO: its next egg is ready then. */
  eggAt: string;
}

export interface FarmBuildingDTO {
  id: string;
  /** farmfield.json buildings[].id */
  kind: string;
  x: number;
  y: number;
  animals: FarmAnimalDTO[];
}

export interface FarmFieldDTO {
  ownerId: string;
  ownerName: string;
  /** Your own farm (you can change it) or someone else's (you can only look around). */
  mine: boolean;
  owned: boolean;
  /** Row spots on the plot (made rows + empty spots). */
  rowSpots: number;
  /** Row spots a new plot comes with. */
  startRows: number;
  maxRows: number;
  plotPrice: number;
  rowPrice: number;
  seedsPerRow: number;
  harvestPerRow: number;
  growMinutes: number;
  wetMinutes: number;
  /** Seeds that grow here (food items with growMinutes and produceId). */
  seedIds: string[];
  rows: FarmRowDTO[];
  /** Land size step (an index into landSteps) and its size in cells. */
  land: number;
  landSteps: FarmFieldConfig['land'];
  buildingKinds: FarmFieldConfig['buildings'];
  buildings: FarmBuildingDTO[];
  /** Farm animals you can buy for a pen or barn (items.json ids). */
  animalIds: string[];
  serverNow: string;
  /** Your coins (0 on someone else's farm). */
  coins: number;
}

/** A farm you can visit. */
export interface FarmListingDTO {
  userId: string;
  displayName: string;
  friend: boolean;
}

export const farmPlantSchema = z.object({ seedId: z.string().min(1).max(80) });
const cell = z.number().int().min(0).max(80);
export const farmBuildSchema = z.object({ kind: z.string().min(1).max(40), x: cell, y: cell });
export const farmMoveSchema = z.object({ x: cell, y: cell });
export const farmAnimalSchema = z.object({ itemId: z.string().min(1).max(80) });
