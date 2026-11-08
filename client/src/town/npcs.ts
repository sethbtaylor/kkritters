// Townsfolk who walk around the town map. Each one walks back and forth along a route; where
// they are comes from the clock, so every player sees them in the same place.

export interface Npc {
  id: string;
  name: string;
  speciesId: string;
  /** Points (in cells) to walk between, back and forth. */
  route: [number, number][];
  /** Cells per second. */
  speed: number;
  lines: string[];
}

export const NPCS: Npc[] = [
  {
    id: 'mayor',
    name: 'Mayor Puddleworth',
    speciesId: 'highland_cow',
    route: [[3, 4.75], [35, 4.75]],
    speed: 0.8,
    lines: ['Welcome to our town! Have you tried the Ferris wheel?', 'Remember to feed your pets every day!', 'I love a good parade. And a good snack.'],
  },
  {
    id: 'officer',
    name: 'Officer Biscuit',
    speciesId: 'dog_dalmatian',
    route: [[3, 15.75], [34, 15.75]],
    speed: 1,
    lines: ['Look both ways before crossing the street!', 'Rides go on the road, paws go on the sidewalk.', 'Stay safe and have fun!'],
  },
  {
    id: 'mail',
    name: 'Pip the Mail Carrier',
    speciesId: 'penguin',
    route: [[3, 12.75], [18.6, 12.75], [18.6, 20.75], [3, 20.75]],
    speed: 1.2,
    lines: ["Mail's here! Check your mailbox at the Post Office.", 'So many letters, so little time!', 'Waddle, waddle, deliver!'],
  },
  {
    id: 'mochi',
    name: 'Mochi',
    speciesId: 'panda',
    route: [[21, 20.75], [35, 20.75]],
    speed: 0.7,
    lines: ['I just moved to Home Lane. Hi, neighbor!', 'Have you seen the windmill? It goes round and round!', 'Bamboo snacks are the best snacks.'],
  },
  {
    id: 'granny',
    name: 'Granny Fern',
    speciesId: 'bunny',
    route: [[21, 33.6], [34.5, 33.6], [35, 25], [24.5, 25]],
    speed: 0.6,
    lines: ['The flowers in the park smell lovely today.', 'Have you painted at the easel yet?', 'Back in my day, we hopped everywhere!'],
  },
  {
    id: 'coach',
    name: 'Coach Dash',
    speciesId: 'dog_corgi',
    route: [[23.6, 37.6], [32.5, 37.6]],
    speed: 1.1,
    lines: ['Want to play some soccer? The field is right here!', 'Kick with your paws, not your nose!', 'Practice makes perfect!'],
  },
  {
    id: 'sunny',
    name: 'Sunny',
    speciesId: 'fox',
    route: [[3, 27], [8.6, 30.6], [16.6, 32.6]],
    speed: 0.9,
    lines: ['The water is perfect today!', 'Building sandcastles is my favorite.', "Don't forget your fur-screen!"],
  },
  {
    id: 'captain',
    name: 'Captain Barnacle',
    speciesId: 'frog',
    route: [[12, 25], [3.4, 25.2]],
    speed: 0.5,
    lines: ['Ahoy! The sea is calm today.', 'I once saw a fish as big as a bus! Well, almost.', 'Ribbit! The beach is the best place to relax.'],
  },
  {
    id: 'scout',
    name: 'Scout',
    speciesId: 'dog_beagle',
    // Friendly Row's far sidewalk, in the neighborhood (the shortest neighborhood reaches x 62).
    route: [[38.6, 31.75], [59.5, 31.75]],
    speed: 0.9,
    lines: ["Everybody's home is on these streets. Knock and say hi!", 'I know every house in the neighborhood by its smell.', 'New neighbors move in all the time!'],
  },
];

const routeLength = (r: [number, number][]) => r.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - r[i]![0], p[1] - r[i]![1]), 0);

/** Where an NPC is at `now` (ms), which way it faces, and whether it's pausing at an end. */
export function npcAt(npc: Npc, now: number): { x: number; y: number; facing: 1 | -1 } {
  const len = routeLength(npc.route);
  // Each one starts at a different point along its route.
  const phase = (npc.id.charCodeAt(0) * 7 + npc.id.length * 13) % Math.max(1, Math.round(len));
  let d = ((now / 1000) * npc.speed + phase) % (len * 2);
  const back = d > len;
  if (back) d = len * 2 - d;
  for (let i = 1; i < npc.route.length; i++) {
    const a = npc.route[i - 1]!;
    const b = npc.route[i]!;
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= seg || i === npc.route.length - 1) {
      const t = seg ? Math.min(1, d / seg) : 0;
      const dx = (b[0] - a[0]) * (back ? -1 : 1);
      return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, facing: dx < 0 ? -1 : 1 };
    }
    d -= seg;
  }
  const last = npc.route.at(-1)!;
  return { x: last[0], y: last[1], facing: 1 };
}
