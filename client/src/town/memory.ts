// Where things were when you last left the town map, and which pet is out. Kept while the app
// stays open (not saved anywhere), so going into a shop and back out puts you at its door.
import { buildTownMap, doorById, outsideDoor } from './map.ts';

/** Where you and your ride are on the town map, in cells. */
export interface TownMotion {
  x: number;
  y: number;
  facing: 1 | -1;
  rideX: number;
  rideY: number;
  rideFacing: 1 | -1;
  driving: boolean;
}

export const townMemory: {
  petId: string | null;
  rideId: string | null;
  motion: TownMotion | null;
  /** The place you were last inside (for a game's "Back to..." link). Cleared on the street. */
  lastPlaceId: string | null;
  /** Where your pet stood when it left a place for a game or another page, to stand there again on return. */
  placeSpot: { placeId: string; x: number; y: number; facing: 1 | -1 } | null;
  /** A Pizza Delivery round the shop's bike fixture just started, picked up once the street loads. */
  pendingDelivery: { sessionId: string } | null;
  /** Set while you're exploring the new world map (/world test page): where you stood, so
   *  leaving a building or game takes you back there instead of the grid town. */
  world: { x: number; y: number; ride?: { x: number; y: number; vehicleId: string }; driving?: boolean } | null;
} = {
  petId: null,
  rideId: null,
  motion: null,
  lastPlaceId: null,
  placeSpot: null,
  pendingDelivery: null,
  world: null,
};

/** Where "outside" is: the world test map if that's where you came from, else the town. */
export const outsidePath = () => (townMemory.world ? '/world' : '/town');

// Places' doors don't depend on the neighborhood, so a map without homes finds them.
const someMap = () => buildTownMap({ homes: [], meId: null, hasGarage: false });

/** Back on the street: the place memory no longer applies. */
export function leftPlaces() {
  townMemory.lastPlaceId = null;
  townMemory.placeSpot = null;
}

/**
 * Called when a place opens. If the map still remembers you somewhere else (you came in from a
 * game or a link, not through this door), move you to this place's door, so leaving puts you
 * outside the right building.
 */
export function enterPlace(placeId: string, petId: string) {
  townMemory.lastPlaceId = placeId;
  const door = doorById(someMap(), placeId);
  const last = townMemory.motion;
  if (door && last && door.cells.some((c) => Math.abs(c.x + 0.5 - last.x) < 1.5 && Math.abs(c.y + 0.5 - last.y) < 1.5)) {
    townMemory.petId = petId;
    return;
  }
  arriveAt(placeId, petId);
}

/** Jumping straight into a place from somewhere else (e.g. "Go to the doctor"): come back out at its door, on foot. */
export function arriveAt(placeId: string, petId: string) {
  townMemory.petId = petId;
  const spot = outsideDoor(someMap(), placeId);
  if (!spot) return;
  const last = townMemory.motion;
  townMemory.motion = {
    x: spot.x,
    y: spot.y,
    facing: 1,
    rideX: last?.rideX ?? -1,
    rideY: last?.rideY ?? -1,
    rideFacing: last?.rideFacing ?? 1,
    driving: false,
  };
}
