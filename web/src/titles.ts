// Tavern titles: earned from a player's record on the realm (GetStats), the
// same numbers anyone can read on gnoweb. They change nothing in the game.

export type Record = { games: number; wins: number; bids: number; calls: number; callsRight: number; caught: number };

export type Title = { name: string; how: string; has(r: Record): boolean };

export const TITLES: Title[] = [
  { name: "Tavern champion", how: "Win 3 games.", has: (r) => r.wins >= 3 },
  { name: "Bloodhound", how: "Call 3 or more bids a lie, and be right at least 3 times in 5.", has: (r) => r.calls >= 3 && r.callsRight * 5 >= r.calls * 3 },
  { name: "Silver tongue", how: "Make 15 bids and be caught lying no more than once.", has: (r) => r.bids >= 15 && r.caught <= 1 },
  { name: "Brazen", how: "Get caught lying 3 times, and keep bidding.", has: (r) => r.caught >= 3 },
  { name: "Regular", how: "Play 5 games.", has: (r) => r.games >= 5 },
];

export const FIRST_TITLE: Title = { name: "Fresh cup", how: "Play a game.", has: (r) => r.games >= 1 };

/** Every title a record holds, best first; a new player holds "Fresh cup". */
export function titlesOf(r: Record): string[] {
  const got = TITLES.filter((t) => t.has(r)).map((t) => t.name);
  return got.length ? got : r.games ? [FIRST_TITLE.name] : [];
}
