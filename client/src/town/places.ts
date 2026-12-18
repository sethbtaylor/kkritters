// The insides of the places on the town street. Each one is drawn like a room in your house
// (same grid), with shelves and counters instead of your furniture. Your pet walks around
// and uses things by walking up to them.
import type { ClothingSlot, FurnitureItem, ItemCategory, RoomType } from '@kk/shared';

export interface Cell {
  x: number;
  y: number;
}

/** What walking up to something lets you do. */
export type Use =
  | { kind: 'shelf'; label: string; title: string; category: ItemCategory; slot?: ClothingSlot }
  /** A room theme set (themes.json): buy it whole or piece by piece. */
  | { kind: 'theme'; label: string; themeId: string }
  /** The shopkeeper says hello. Walking up lets you talk to them and browse the whole shop. */
  | { kind: 'talk'; line: string; tips?: string[] }
  /** The doctor's exam table: treat sick pets. */
  | { kind: 'doctor'; label: string }
  /** The post office counter: read and send notes. */
  | { kind: 'mail'; label: string }
  /** The post office gift table: send presents to friends and open ones that came for you. */
  | { kind: 'gifts'; label: string }
  /** The post office trading table: swap coins and items with friends. */
  | { kind: 'trades'; label: string }
  /** The real estate desk: homes for sale, and moving between homes you own. */
  | { kind: 'realty'; label: string }
  /** The Job Office board: send pets to work shifts (jobs.json). */
  | { kind: 'jobs'; label: string }
  /** The park easel: the group painting game. */
  | { kind: 'easel'; label: string }
  /** The park's friend board: your friends and friend requests. */
  | { kind: 'friends'; label: string }
  /** An arcade cabinet for one minigame (minigames.json id), or the Daily Spin ('wheel'). */
  | { kind: 'game'; label: string; gameId: string }
  | { kind: 'exit'; label: string }
  | { kind: 'link'; label: string; to: string };

export interface Fixture {
  id: string;
  /** A sprite manifest `ui` key, or a catalog item id (shown as a display piece). */
  art: string;
  placement: FurnitureItem['placement'];
  x: number;
  y: number;
  w: number;
  h: number;
  flip?: boolean;
  use?: Use;
}

export interface Place {
  id: string;
  name: string;
  blurb: string;
  room: RoomType;
  fixtures: Fixture[];
  /** Stands behind the counter. Their color is the species' first one. */
  keeper?: { speciesId: string; x: number; y: number; name?: string };
  /** Where your pet appears: just in front of the way-out door. */
  entry: Cell;
  /** Ride Shop: where the rides for sale stand (3 cells wide). Park: where friends hang out. */
  slots: Cell[];
}

const room = (id: string, cols: number, floorRows: number): RoomType => ({
  id: `place-${id}`,
  name: id,
  description: '',
  cols,
  floorRows,
  wallRows: 3,
});

const door = (x: number): Fixture => ({
  id: 'door',
  art: 'place-door',
  placement: 'wall',
  x,
  y: 1,
  w: 2,
  h: 2,
  use: { kind: 'exit', label: 'Go back outside' },
});

const counter = (x: number, y: number, line: string, tips: string[] = []): Fixture => ({
  id: 'counter',
  art: 'place-counter',
  placement: 'floor',
  x,
  y,
  w: 3,
  h: 1,
  use: { kind: 'talk', line, tips },
});

const shelf = (id: string, art: string, x: number, w: number, use: Extract<Use, { kind: 'shelf' }>): Fixture => ({
  id,
  art,
  placement: 'floor',
  x,
  y: 0,
  w,
  h: 1,
  use,
});

const theme = (themeId: string, art: string, x: number, y: number, w: number, label: string): Fixture => ({
  id: `theme-${themeId}`,
  art,
  placement: 'floor',
  x,
  y,
  w,
  h: 1,
  use: { kind: 'theme', label, themeId },
});

const decor = (art: string, placement: Fixture['placement'], x: number, y: number, w: number, h: number): Fixture => ({
  id: `decor-${art}-${x}-${y}`,
  art,
  placement,
  x,
  y,
  w,
  h,
});

const PLACES: Place[] = [
  {
    id: 'treats',
    name: 'Treat Trail',
    blurb: 'Snacks and toys for your pets.',
    room: room('treats', 10, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'bunny', x: 7, y: 2, name: 'Clover' },
    slots: [],
    fixtures: [
      door(1),
      decor('furniture.sunflower_painting', 'wall', 4, 0, 2, 1),
      shelf('food', 'place-shelf-food', 4, 2, { kind: 'shelf', label: 'Look at the food shelf', title: 'Food', category: 'food' }),
      shelf('toys', 'place-toy-bin', 7, 2, { kind: 'shelf', label: 'Look in the toy bin', title: 'Toys', category: 'toy' }),
      decor('furniture.round_rug', 'rug', 2, 2, 2, 2),
      decor('furniture.potted_fern', 'floor', 0, 4, 1, 1),
      counter(6, 3, 'Welcome to Treat Trail! Snacks are on the shelf, and toys are in the bin.', ["Hungry pets get sad fast. Keep a few snacks in your bag!", "Toys make your pet happy. Play with them from your bag or at home.", "Seeds grow into food if you have a garden patch at home."]),
    ],
  },
  {
    id: 'furniture',
    name: 'Nook & Nettle',
    blurb: 'Furniture, wallpaper and floors.',
    room: room('furniture', 21, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'panda', x: 2, y: 2, name: 'Mochi' },
    slots: [],
    fixtures: [
      door(1),
      decor('furniture.party_bunting', 'wall', 4, 0, 3, 1),
      shelf('sofa', 'furniture.comfy_sofa', 4, 3, { kind: 'shelf', label: 'Browse furniture', title: 'Furniture', category: 'furniture' }),
      decor('furniture.acorn_lamp', 'floor', 7, 0, 1, 1),
      shelf('samples', 'place-sample-rack', 9, 2, { kind: 'shelf', label: 'Look at wallpaper and floors', title: 'Wallpaper & floors', category: 'decor' }),
      decor('furniture.patchwork_rug', 'rug', 5, 2, 3, 2),
      decor('furniture.puffy_armchair', 'floor', 10, 4, 1, 1),
      // The theme corner: walk up to a set's display piece to see the whole set.
      decor('furniture.magic_mirror', 'wall', 11, 0, 1, 2),
      decor('furniture.waterfall_painting', 'wall', 13, 0, 2, 1),
      theme('princess', 'furniture.little_throne', 11, 0, 1, 'Look at the Princess set'),
      decor('furniture.star_wand_lamp', 'floor', 12, 0, 1, 1),
      theme('jungle', 'furniture.bongo_drums', 14, 0, 1, 'Look at the Jungle set'),
      theme('pirate', 'furniture.treasure_chest', 12, 3, 2, 'Look at the Pirate set'),
      decor('furniture.barrel_seat', 'floor', 14, 3, 1, 1),
      // The kitchen corner.
      decor('furniture.hanging_pots', 'wall', 16, 0, 2, 1),
      theme('kitchen', 'furniture.bubbling_stove', 16, 0, 1, 'Look at the Kitchen set'),
      decor('furniture.frosty_fridge', 'floor', 17, 0, 1, 1),
      decor('furniture.ladderback_chair', 'floor', 17, 3, 1, 1),
      // The backyard corner.
      decor('furniture.birdhouse', 'wall', 19, 0, 1, 1),
      theme('backyard', 'furniture.bird_bath', 19, 0, 1, 'Look at the Backyard set'),
      decor('furniture.garden_gnome', 'floor', 20, 0, 1, 1),
      decor('furniture.deck_chair', 'floor', 20, 3, 1, 1),
      counter(1, 3, "Hello! Try the sofa, look at the wallpaper samples, and don't miss the new theme sets in the corner!", ["Buying a whole theme set is cheaper than buying the pieces one by one.", "Wallpaper and floors change the whole look of a room.", "Some furniture does something when your pet uses it, like beds for napping."]),
    ],
  },
  {
    id: 'clothes',
    name: 'Thread & Thimble',
    blurb: 'Hats, sweaters and shoes for every outing.',
    room: room('clothes', 10, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'fox', x: 7, y: 2, name: 'Rusty' },
    slots: [],
    fixtures: [
      door(1),
      decor('furniture.plant_shelf', 'wall', 6, 0, 2, 1),
      shelf('hats', 'place-hat-stand', 4, 1, { kind: 'shelf', label: 'Try the hat stand', title: 'Hats', category: 'clothing', slot: 'hat' }),
      shelf('tops', 'place-clothes-rack', 6, 2, { kind: 'shelf', label: 'Look at the clothes rack', title: 'Tops & coats', category: 'clothing', slot: 'shirt' }),
      shelf('shoes', 'place-shoe-shelf', 8, 2, { kind: 'shelf', label: 'Look at the shoe shelf', title: 'Shoes', category: 'clothing', slot: 'shoes' }),
      decor('furniture.round_rug', 'rug', 3, 2, 2, 2),
      decor('furniture.puffy_armchair', 'floor', 0, 4, 1, 1),
      counter(6, 3, "Ooh, you'd look great in a hat! Everything's on the racks.", ["Your pet needs a closet at home to change clothes.", "Hats, tops and shoes can all be worn at once.", "Some clothes come in matching sets. Collect them all!"]),
    ],
  },
  {
    id: 'doctor',
    name: 'Dr. Pebble’s Clinic',
    blurb: 'Feeling poorly? The doctor will make your pet better.',
    room: room('doctor', 11, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'penguin', x: 8, y: 2, name: 'Dr. Pebble' },
    slots: [],
    fixtures: [
      door(1),
      decor('place-eye-chart', 'wall', 4, 1, 1, 1),
      decor('place-medicine-cabinet', 'wall', 8, 0, 2, 1),
      {
        id: 'exam',
        art: 'place-exam-table',
        placement: 'floor',
        x: 5,
        y: 0,
        w: 3,
        h: 1,
        use: { kind: 'doctor', label: 'Hop up on the exam table' },
      },
      decor('furniture.potted_fern', 'floor', 10, 0, 1, 1),
      decor('furniture.round_rug', 'rug', 3, 2, 2, 2),
      decor('furniture.puffy_armchair', 'floor', 0, 4, 1, 1),
      decor('furniture.puffy_armchair', 'floor', 1, 4, 1, 1),
      counter(7, 3, "Hello, I'm Dr. Pebble! If your pet is feeling poorly, hop up on the exam table.", ["Sick pets look pale and lose health faster.", "A full tummy and lots of play keep pets healthy.", "If you're short on Plinks, I'll treat your pet for free."]),
    ],
  },
  {
    id: 'post_office',
    name: 'Post Office',
    blurb: 'Send a friendly note or a gift, trade with a friend, or see what came for you.',
    room: room('post_office', 10, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'dog_beagle', x: 6, y: 1 },
    slots: [],
    fixtures: [
      door(1),
      { id: 'cubbies', art: 'place-mail-cubbies', placement: 'wall', x: 4, y: 0, w: 3, h: 1 },
      decor('furniture.bird_clock', 'wall', 8, 0, 1, 1),
      {
        id: 'mail-counter',
        art: 'place-counter',
        placement: 'floor',
        x: 5,
        y: 2,
        w: 3,
        h: 1,
        use: { kind: 'mail', label: 'Check your mailbox' },
      },
      {
        id: 'gift-table',
        art: 'place-gift-table',
        placement: 'floor',
        x: 8,
        y: 3,
        w: 2,
        h: 1,
        use: { kind: 'gifts', label: 'Go to the gift table' },
      },
      {
        id: 'trade-table',
        art: 'place-trade-table',
        placement: 'floor',
        x: 0,
        y: 2,
        w: 2,
        h: 1,
        use: { kind: 'trades', label: 'Go to the trading table' },
      },
      decor('furniture.potted_fern', 'floor', 9, 0, 1, 1),
      decor('furniture.round_rug', 'rug', 2, 3, 2, 2),
      decor('furniture.puffy_armchair', 'floor', 0, 4, 1, 1),
    ],
  },
  {
    id: 'adoption',
    name: 'Adoption Center',
    blurb: 'Pets here are waiting for a loving home.',
    room: room('adoption', 11, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'cat', x: 7, y: 2 },
    slots: [],
    fixtures: [
      door(1),
      decor('furniture.sunflower_painting', 'wall', 4, 0, 2, 1),
      decor('place-pet-pen', 'floor', 4, 0, 3, 1),
      decor('furniture.cloudpuff_bed', 'floor', 8, 0, 2, 1),
      {
        id: 'adopt-desk',
        art: 'place-counter',
        placement: 'floor',
        x: 6,
        y: 3,
        w: 3,
        h: 1,
        use: { kind: 'link', label: 'Adopt a pet', to: '/adopt' },
      },
      decor('furniture.patchwork_rug', 'rug', 2, 2, 3, 2),
      decor('furniture.potted_fern', 'floor', 10, 4, 1, 1),
    ],
  },
  {
    id: 'real_estate',
    name: 'Real Estate Office',
    blurb: 'Find a bigger home, with more rooms for your pets.',
    room: room('real_estate', 11, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'dog_poodle', x: 7, y: 1 },
    slots: [],
    fixtures: [
      door(1),
      // Listings pinned to the wall: the homes for sale.
      decor('town-house', 'wall', 4, 0, 2, 2),
      decor('town-house-mushroom', 'wall', 6, 0, 2, 2),
      decor('town-house-seaside', 'wall', 8, 0, 2, 2),
      {
        id: 'realty-desk',
        art: 'place-counter',
        placement: 'floor',
        x: 6,
        y: 2,
        w: 3,
        h: 1,
        use: { kind: 'realty', label: 'Look at homes for sale' },
      },
      decor('furniture.potted_fern', 'floor', 10, 0, 1, 1),
      decor('furniture.round_rug', 'rug', 2, 2, 2, 2),
      decor('furniture.puffy_armchair', 'floor', 0, 4, 1, 1),
      decor('furniture.puffy_armchair', 'floor', 1, 4, 1, 1),
    ],
  },
  {
    id: 'job_office',
    name: 'Job Office',
    blurb: 'Send a pet to work a shift. Pick them up when it is over to get paid.',
    room: room('job_office', 10, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'dog_husky', x: 7, y: 2, name: 'Biscuit' },
    slots: [],
    fixtures: [
      door(1),
      {
        id: 'job-board',
        art: 'place-job-board',
        placement: 'wall',
        x: 4,
        y: 0,
        w: 3,
        h: 2,
        use: { kind: 'jobs', label: 'Look at the job board' },
      },
      decor('furniture.bird_clock', 'wall', 8, 0, 1, 1),
      counter(6, 3, 'Jobs are on the board! Your pet comes home a little tired, but with Plinks to show for it.', ["Pets can't work when they're too tired. Let them rest first.", "Longer shifts pay more Plinks.", "Come back when the shift is over to collect the pay."]),
      decor('furniture.potted_fern', 'floor', 9, 0, 1, 1),
      decor('furniture.round_rug', 'rug', 2, 2, 2, 2),
      decor('furniture.puffy_armchair', 'floor', 0, 4, 1, 1),
    ],
  },
  {
    id: 'pizza',
    name: 'Toasty Paws Pizza',
    blurb: 'Hot pizza, made to order. Work a shift at the oven or take the bike out for deliveries.',
    room: room('pizza', 10, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'highland_cow', x: 7, y: 2, name: 'Buttercup' },
    slots: [],
    fixtures: [
      door(1),
      {
        id: 'oven',
        art: 'place-pizza-oven',
        placement: 'floor',
        x: 4,
        y: 0,
        w: 2,
        h: 1,
        use: { kind: 'game', label: 'Work a shift at the oven', gameId: 'pizza_shift' },
      },
      {
        id: 'delivery-bike',
        art: 'place-pizza-bike',
        placement: 'floor',
        x: 0,
        y: 0,
        w: 2,
        h: 1,
        use: { kind: 'game', label: 'Deliver pizzas around town', gameId: 'pizza_delivery' },
      },
      decor('furniture.sunflower_painting', 'wall', 7, 0, 2, 1),
      counter(6, 3, "Welcome to Toasty Paws! Want to help out? Walk up to the oven and I'll hand you an apron.", ["Take the pizza out when it's golden. Leave it in too long and it burns!", "Hop on the delivery bike to bring pizzas around town."]),
      decor('furniture.stump_table', 'floor', 1, 3, 1, 1),
      decor('furniture.mushroom_stool', 'floor', 0, 3, 1, 1),
      decor('furniture.mushroom_stool', 'floor', 2, 3, 1, 1),
      decor('furniture.potted_fern', 'floor', 9, 0, 1, 1),
    ],
  },
  {
    id: 'soda',
    name: 'Fizz Burrow',
    blurb: 'Fizzy drinks poured fresh. Work a shift at the fountain to earn coins.',
    room: room('soda', 10, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'frog', x: 7, y: 2, name: 'Hopper' },
    slots: [],
    fixtures: [
      door(1),
      {
        id: 'fountain',
        art: 'place-soda-fountain',
        placement: 'floor',
        x: 4,
        y: 0,
        w: 2,
        h: 1,
        use: { kind: 'game', label: 'Work a shift at the soda fountain', gameId: 'soda_shift' },
      },
      decor('furniture.party_bunting', 'wall', 7, 0, 3, 1),
      counter(6, 3, 'Ribbit! Welcome to Fizz Burrow. The fountain could use a helper, if you want to pour some drinks.', ["Read each ticket carefully: cup size, flavor, ice, then extras.", "Every drink made just right pays."]),
      decor('furniture.round_rug', 'rug', 1, 2, 2, 2),
      decor('furniture.floor_cushion', 'floor', 0, 4, 1, 1),
      decor('furniture.floor_cushion', 'floor', 3, 4, 1, 1),
      decor('furniture.plant_shelf', 'wall', 4, 0, 2, 1),
    ],
  },
  {
    id: 'park',
    name: 'The Park',
    blurb: 'Wander around and say hi to your friends.',
    room: room('park', 14, 6),
    entry: { x: 2, y: 0.7 },
    fixtures: [
      { id: 'gate', art: 'town-park-gate', placement: 'wall', x: 0, y: 0, w: 4, h: 3, use: { kind: 'exit', label: 'Go back to the street' } },
      { id: 'friend-board', art: 'park-friend-board', placement: 'wall', x: 6, y: 0, w: 2, h: 2, use: { kind: 'friends', label: 'Look at your friends' } },
      { id: 'sports', art: 'town-sports-gate', placement: 'wall', x: 10, y: 0, w: 3, h: 3, use: { kind: 'link', label: 'Play soccer', to: '/games/pet_soccer' } },
      decor('park-tree', 'floor', 4, 0, 2, 1),
      decor('park-tree', 'floor', 8, 0, 2, 1),
      decor('place-fountain', 'floor', 6, 2, 2, 1),
      { id: 'easel', art: 'park-easel', placement: 'floor', x: 12, y: 1, w: 2, h: 1, use: { kind: 'easel', label: 'Paint at the easel' } },
      decor('place-flowerbed', 'floor', 12, 3, 2, 1),
      decor('town-bench', 'floor', 2, 4, 2, 1),
      decor('town-bench', 'floor', 10, 4, 2, 1),
    ],
    slots: [
      { x: 3, y: 2 }, { x: 9, y: 2 }, { x: 5, y: 3 }, { x: 11, y: 1 }, { x: 1, y: 2 }, { x: 8, y: 4 },
      { x: 13, y: 4 }, { x: 4, y: 5 }, { x: 12, y: 5 }, { x: 6, y: 4 }, { x: 1, y: 5 }, { x: 3, y: 1 },
    ],
  },
];

/** The Ride Shop grows sideways when there are more rides than fit (2 rows of rides). */
export function rideShopPlace(rideCount: number): Place {
  const perRow = Math.max(2, Math.ceil(rideCount / 2));
  const cols = Math.max(13, 4 + perRow * 4 + 1);
  const slots: Cell[] = [];
  for (const y of [1, 3]) for (let i = 0; i < perRow; i++) slots.push({ x: 4 + i * 4, y });
  return {
    id: 'ride_shop',
    name: 'The Ride Shop',
    blurb: 'Walk up to a ride to take a look. Rides you buy wait at home.',
    room: room('ride_shop', cols, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'dog_corgi', x: 1, y: 2, name: 'Gus' },
    slots,
    fixtures: [
      door(1),
      decor('place-tool-wall', 'wall', 5, 0, 3, 1),
      decor('place-tire-stack', 'floor', cols - 1, 0, 1, 1),
      counter(0, 3, "Every ride here is ready to roll! Once it's yours, pick it from your garage at home.", ["Faster rides get you around town quicker.", "You can own lots of rides and pick a different one each day."]),
    ],
  };
}

/** The arcade: one cabinet per minigame along the back wall, plus the Daily Spin wheel. */
export function arcadePlace(games: { id: string; name: string }[]): Place {
  const cabinets = [{ id: 'wheel', name: 'the Daily Spin' }, ...games];
  const cols = Math.max(10, 4 + cabinets.length * 3);
  return {
    id: 'arcade',
    name: 'The Arcade',
    blurb: `Play games to earn coins. Each game pays up to a daily limit.`,
    room: room('arcade', cols, 5),
    entry: { x: 2, y: 0.7 },
    keeper: { speciesId: 'dog_pug', x: 1, y: 3 },
    slots: [],
    fixtures: [
      door(1),
      ...cabinets.map(
        (g, i): Fixture => ({
          id: `game-${g.id}`,
          art: g.id === 'wheel' ? 'wheel-badge' : 'place-arcade-cabinet',
          placement: g.id === 'wheel' ? 'wall' : 'floor',
          x: 4 + i * 3,
          y: 0,
          w: 2,
          h: g.id === 'wheel' ? 2 : 1,
          use: { kind: 'game', label: g.id === 'wheel' ? 'Spin the Daily Spin' : `Play ${g.name}`, gameId: g.id },
        }),
      ),
      decor('furniture.patchwork_rug', 'rug', 4, 2, 3, 2),
      decor('furniture.floor_cushion', 'floor', cols - 1, 4, 1, 1),
    ],
  };
}

export function placeById(id: string, rideCount: number, games: { id: string; name: string }[] = []): Place | undefined {
  if (id === 'ride_shop') return rideShopPlace(rideCount);
  if (id === 'arcade') return arcadePlace(games);
  return PLACES.find((p) => p.id === id);
}

/** Fixtures as furniture, so the house's room view can draw them. */
export function fixtureAsFurniture(f: Fixture, name: string): FurnitureItem {
  return {
    id: f.id,
    category: 'furniture',
    name,
    description: '',
    price: 0,
    buyable: false,
    retired: false,
    placement: f.placement,
    footprint: { w: f.w, h: f.h },
  };
}

export const cellKey = (x: number, y: number) => `${x}:${y}`;

/** Breadth-first search over free cells. Returns the cells to walk through (not including `from`). */
export function findPath(from: Cell, to: Cell, isFree: (c: Cell) => boolean): Cell[] | null {
  const prev = new Map<string, Cell | null>([[cellKey(from.x, from.y), null]]);
  const queue = [from];
  while (queue.length) {
    const c = queue.shift()!;
    if (c.x === to.x && c.y === to.y) {
      const path: Cell[] = [];
      for (let n: Cell | null = c; n && (n.x !== from.x || n.y !== from.y); n = prev.get(cellKey(n.x, n.y)) ?? null) path.unshift(n);
      return path;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n = { x: c.x + dx, y: c.y + dy };
      if (!prev.has(cellKey(n.x, n.y)) && isFree(n)) {
        prev.set(cellKey(n.x, n.y), c);
        queue.push(n);
      }
    }
  }
  return null;
}
