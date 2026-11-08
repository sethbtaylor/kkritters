const STARTS = ['Bis', 'Pip', 'Mo', 'Tu', 'Fen', 'Bo', 'Wim', 'Lu', 'Ki', 'Nub', 'Dot', 'Pud', 'Zu', 'Sol', 'Ma'];
const ENDS = ['cuit', 'kin', 'ble', 'zy', 'pop', 'bit', 'let', 'mo', 'nugget', 'sy', 'dle', 'bean', 'ster', 'wick'];

export function randomPetName() {
  const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;
  return pick(STARTS) + pick(ENDS);
}
