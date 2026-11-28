export type Group = {name:string;words:string[];rank:number};
export type Puzzle = {id:string;groups:Group[]};
export type Mode = 'daily'|'practice';
type Result = {won:boolean;hardestFirst:boolean;descending:boolean;noMistakes?:boolean};
export type Stats = Record<Mode,Record<string,Result>>;
export type NoteColor = 'yellow'|'green'|'blue'|'purple';
export type Notes = Record<string,NoteColor[]>;
export type GuessOutcome = 'correct'|'one-away'|'incorrect'|'unknown';
export type Guess = { words:string[];outcome:GuessOutcome };
export type PuzzleState = { remaining:string[];solved:number[];strikes:number;selected:string[];history:Guess[];notes:Notes };
export function dayNumber(date = new Date()) { return Math.floor(date.getTime()/86400000); }
export function shuffle<T>(items:readonly T[], random = Math.random) { const a=[...items]; for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1)); [a[i],a[j]]=[a[j],a[i]];} return a; }
export function evaluate(groups:readonly Group[], selected:readonly string[]) { const counts=groups.map(g=>g.words.filter(w=>selected.includes(w)).length); const match=counts.indexOf(4); return {match, oneAway:match<0 && counts.includes(3)}; }
// Fixed permutation: the same UTC day maps to the same puzzle everywhere.
export function schedule<T>(puzzles:readonly T[], day:number) { let seed=0x5eed1234; const order=shuffle(puzzles,()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}); return order[((day%order.length)+order.length)%order.length]; }
// Version 3 freezes the first 365 boards for dates from 2026-10-30 UTC.
export const YEAR_START = 20756;
export function dailySchedule<T>(puzzles:readonly T[], day:number) {
  if (day < YEAR_START) return schedule(puzzles.slice(0, 7), day);
  if (puzzles.length < 365) throw new Error('The daily schedule requires 365 boards');
  return schedule(puzzles.slice(0, 365), day - YEAR_START);
}
export function dailyStorageKey(prefix:string, day:number) {
  return `${prefix}daily-${day < YEAR_START ? '' : 'v3-'}${day}`;
}
export function validate(puzzles:readonly Puzzle[]) { const ids=new Set(), boards=new Set(); return puzzles.every(p=>{const groups=p.groups, words=groups.flatMap(g=>g.words), signature=[...words].sort().join('|');if(ids.has(p.id)||boards.has(signature))return false;ids.add(p.id);boards.add(signature);return groups.length===4 && groups.every(g=>g.name && g.words.length===4 && g.words.every(w=>typeof w==='string' && w.trim()===w && w.length>0)) && new Set(words).size===16 && [...groups.map(g=>g.rank)].sort().join(',')==='1,2,3,4';}); }
export function achievement(groups:readonly Group[], solved:readonly number[]) { const ranks=solved.map(i=>groups[i].rank); return {hardestFirst:ranks[0]===4,descending:ranks.join(',')==='4,3,2,1'}; }
export function record(stats:Stats, mode:Mode, id:string, groups:readonly Group[], state:PuzzleState) {
  if(state.solved.length!==4 && state.strikes>0) return stats;
  const next=structuredClone(stats); next[mode] ??= {};
  const existing=next[mode][id];
  // A saved completed game can fill in a missing historical result; older
  // aggregate records alone do not contain enough information to infer it.
  if(existing) {
    if(existing.won && existing.noMistakes === undefined && state.solved.length===4 && Number.isInteger(state.strikes) && state.strikes>=0 && state.strikes<=4) existing.noMistakes=state.strikes===4;
    return next;
  }
  const won=state.solved.length===4;
  next[mode][id]={won,...achievement(groups,state.solved),noMistakes:won && state.strikes===4};
  return next;
}
export function totals(records:Readonly<Record<string,Result>>={}) {
  const values=Object.values(records);
  return {played:values.length,won:values.filter(x=>x.won).length,hardestFirst:values.filter(x=>x.hardestFirst).length,descending:values.filter(x=>x.descending).length,noMistakes:values.filter(x=>x.won && x.noMistakes===true).length,unknownNoMistakes:values.filter(x=>x.won && typeof x.noMistakes!=='boolean').length};
}

// Notes are independent hypotheses; migrate the earlier single-color format on read.
export const NOTE_COLORS:NoteColor[] = ['yellow','green','blue','purple'];
export function normalizeNotes(notes:unknown) {
  if (!notes || typeof notes !== 'object' || Array.isArray(notes)) return {};
  const result:Notes = {};
  for (const [word, value] of Object.entries(notes as Record<string,unknown>)) {
    const values = Array.isArray(value) ? value : [value];
    const colors = NOTE_COLORS.filter(color => values.includes(color));
    if (colors.length) result[word] = colors;
  }
  return result;
}
export function setNote(notes:unknown, word:string, color:NoteColor) {
  const next = normalizeNotes(notes);
  if (!NOTE_COLORS.includes(color)) return next;
  const colors = next[word] || [];
  const toggled = colors.includes(color) ? colors.filter(c => c !== color) : [...colors, color];
  if (toggled.length) next[word] = NOTE_COLORS.filter(c => toggled.includes(c));
  else delete next[word];
  return next;
}

// Earlier saves contain sorted word signatures; recover their results from the same puzzle.
export function guessSignature(words:readonly string[]) { return [...words].sort().join('|'); }
export function guessOutcome(groups:readonly Group[], words:readonly string[]):GuessOutcome { const result=evaluate(groups, words); return result.match >= 0 ? 'correct' : result.oneAway ? 'one-away' : 'incorrect'; }
export function normalizeHistory(history:unknown, groups:readonly Group[]):Guess[] {
  if (!Array.isArray(history)) return [];
  return history.map((entry:unknown) => {
    if (typeof entry === 'string') {
      const words=entry.split('|');
      return {words, outcome: words.length === 4 ? guessOutcome(groups, words) : 'unknown'};
    }
    return entry as Guess;
  });
}
export function hasGuess(history:readonly Guess[], words:readonly string[]) {
  const signature=guessSignature(words);
  return history.some(entry => Array.isArray(entry.words) && guessSignature(entry.words) === signature);
}

// Feedback reflects the most recent submitted guess only, including migrated saves.
export function lastGuessFeedback(history:readonly Guess[]) {
  const last = Array.isArray(history) ? history.at(-1) : null;
  return last && Array.isArray(last.words) && ['incorrect','one-away'].includes(last.outcome)
    ? {outcome:last.outcome, words:last.words} : null;
}
