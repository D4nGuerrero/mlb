import records from './uniforms.json' with { type: 'json' };
import type { Team, Side, Person } from './types';

export interface Member {
  id: number;
  name: string;
  back: string;
  number: string;
  position: string;
  title: string;
  assigned: boolean;
}
type Sheet = {
  players: Record<number, [string, string]>;
  staff: [number, string, string, string, string][];
};
const sheets = records as unknown as Record<number, Sheet>;
sheets[9901] = {
  players: Object.fromEntries(
    'CF SS RF 1B DH 3B LF C 2B C SS LF 1B SP SP SP SP SP RP RP RP RP RP RP RP CP'
      .split(' ').map((position, i) => [990100 + i, ['', position]]),
  ),
  staff: [
    [990201, 'Magnus Dale', '', 'MNGR', 'Manager'],
    [990202, 'Will Strand', '', 'COAB', 'Bench coach'],
    [990203, 'Luis Soto', '', 'COAP', 'Pitching coach'],
    [990204, 'Roy Hansen', '', 'COAU', 'Bullpen coach'],
    [990205, 'Chris Lund', '', 'COA1', 'First base coach'],
    [990206, 'Alex Shaw', '', 'COA3', 'Third base coach'],
    [990207, 'Ian Miles', '', 'BCAT', 'Bullpen catcher'],
    [990208, 'Ben Dahl', '', 'BCAT', 'Bullpen catcher'],
  ],
};
export const zones = ['3B', 'SS', '2B', '1B', 'LF', 'CF', 'RF', 'C'];

export function buildClub(team: Team, seed = 0) {
  const sheet = sheets[team.id] ?? { players: {}, staff: [] };
  const used = new Set([
    ...Object.values(sheet.players).map((r) => r[0]),
    ...sheet.staff.map((r) => r[2]),
    '42',
  ]);
  const members = new Map<number, Member>();
  let state = (seed ^ Math.imul(team.id, 0x9e3779b9)) >>> 0;
  function add(id: number, name: string, number: string, position: string, title = position) {
    const existing = members.get(id);
    if (existing) return existing;
    const assigned = !number;
    if (assigned) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      let pick = 1 + Math.floor((state / 4294967296) * 99);
      while (used.has(String(pick))) pick = (pick % 99) + 1;
      number = String(pick);
      used.add(number);
    }
    const parts = name
      .trim()
      .replace(/\s+(?:jr\.?|sr\.?|ii|iii|iv)$/i, '')
      .split(/\s+/);
    const back = parts
      .slice(parts.length > 1 ? 1 : 0)
      .join(' ')
      .toUpperCase();
    const member = { id, name, back, number, position, title, assigned };
    members.set(id, member);
    return member;
  }
  function player(p: Person) {
    const [number, position] = sheet.players[p.id] ?? ['', ''];
    return add(p.id, p.name, number, position);
  }
  const bats = team.bats.map(player);
  const arms = team.arms.map(player);
  const staff = sheet.staff.map((row) => add(...row));
  const byJob = (...jobs: string[]) =>
    jobs.map((job) => staff.find((c) => c.position === job)).find(Boolean);
  const manager = byJob('MNGR');
  const bases = [byJob('COA3'), byJob('COA1')];
  const call = byJob('COAP');
  const answer =
    byJob('COAU', 'COPA') ??
    staff.find((c) => c !== call && c.position === 'COAP') ??
    byJob('COAC', 'ASSC');
  const receivers = staff.filter((c) => c.position === 'BCAT');
  const priority = [manager, byJob('COAB'), call].filter((p): p is Member => !!p);
  const rail = [
    ...priority,
    ...staff.filter((c) => !priority.includes(c) && c !== answer && !receivers.includes(c)),
  ];
  const starters = arms.slice(0, 5).filter((p) => !bats.includes(p));
  const relief = arms.slice(5).filter((p) => !bats.includes(p));
  const defaultOrder = bats.slice(0, 9).map((_, i) => i);
  return {
    team,
    members,
    bats,
    arms,
    staff,
    manager,
    bases,
    call,
    answer,
    receivers,
    rail,
    starters,
    relief,
    defaultOrder,
  };
}
export type ClubRoster = ReturnType<typeof buildClub>;

// The statistical roster has no daily defensive card. Prefer starters in
// their listed positions, a real catcher, then utility players in the nine.
export function defenseCard(club: ClubRoster, order: number[], pitcher: Member) {
  const lineup = order.map((i) => club.bats[i]);
  const available = new Set([...lineup, ...club.bats]);
  available.delete(pitcher);
  const card: Member[] = [];
  const take = (zone: number, p?: Member) => {
    if (p) {
      card[zone] = p;
      available.delete(p);
    }
  };
  for (const [i, pos] of zones.entries()) {
    take(
      i,
      [...available].find((p) => p.position === pos && (i === 7 || lineup.includes(p))),
    );
  }
  for (const [i, pos] of zones.entries()) {
    if (card[i]) continue;
    const group = zones.slice(i < 4 ? 0 : 4, i < 4 ? 4 : 7);
    const regular = [...available].filter((p) => lineup.includes(p) && p.position !== 'DH');
    take(
      i,
      regular.find((p) => group.includes(p.position)) ??
        regular[0] ??
        [...available].find((p) => p.position === pos) ??
        [...available][0],
    );
  }
  return card;
}

export function deployment(
  club: ClubRoster,
  side: Side | undefined,
  batting: boolean,
  pitcher: Member,
  active: number[],
  deck?: number,
) {
  const order = side?.order ?? club.defaultOrder;
  const card = batting ? [] : defenseCard(club, order, pitcher);
  const field = new Set(batting ? active : [pitcher.id, ...card.map((p) => p.id)]);
  if (batting) for (const c of club.bases) if (c) field.add(c.id);
  const next = deck === undefined ? undefined : club.bats[deck];
  const preparing = batting && next && !field.has(next.id) ? next : undefined;
  if (preparing) field.add(preparing.id);
  const available = (p: Member) => !field.has(p.id);
  const pen = club.relief.filter(
    (p) => p !== pitcher && available(p) && !side?.pitchers[club.arms.indexOf(p)]?.pitches,
  );
  const bench = club.bats.filter(available);
  const rail = [
    ...club.rail,
    ...club.starters,
    ...club.relief.filter((p) => !pen.includes(p)),
  ].filter(available);
  return { field, card, preparing, pen, bench, rail };
}
export type Deployment = ReturnType<typeof deployment>;
