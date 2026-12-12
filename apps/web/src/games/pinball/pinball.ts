import type { Difficulty } from '@pb/engine';
import type { ArcadeTable } from '@pb/data';

/**
 * The pinball tables. Each table is a self-contained page in public/ run in a
 * frame: Crown Quest (pinball.html), Hollow Manor (manor.html), Volcano Expedition (volcano.html; its id stays 'fossil')
 * Abyss Dive (abyss.html) and The Clockwork Conjurer (clockwork.html, its sound, models and
 * Midway Derby chapter in public/clockwork/).
 */
export const PINBALL_LEVELS: Difficulty[] = ['easy', 'normal', 'hard'];

export const PINBALL_LEVEL_NOTE: Record<Difficulty, string> = {
  easy: 'Flattest table · the ball rolls slowly',
  normal: 'Gentle slope',
  hard: 'Steeper · faster ball',
};

export type PinballTable = 'crown' | 'manor' | 'fossil' | 'abyss' | 'clockwork' | 'derby';

export interface PinballTableDef {
  id: PinballTable;
  name: string;
  blurb: string;
  /** The page in public/ that runs the table. */
  file: string;
  /** What the table calls itself in the messages it posts to the app. */
  source: string;
  /** Route prefix in the app; the level follows it. */
  route: string;
  /** localStorage key for the normal level's best; other levels add _easy / _hard. */
  hiKey: string;
  colour: string;
  /** Whether the table's games go to the online high-score board and the contest. */
  online: boolean;
  /** The table's name on the server (high-score board, contest). */
  db: ArcadeTable;
  /** Short name for chips and boxes. */
  short: string;
  /** A race (Midway Derby): the best is the fastest winning time in seconds, not a score. */
  race?: boolean;
  howTo: string;
}

export const PINBALL_TABLES: Record<PinballTable, PinballTableDef> = {
  crown: {
    id: 'crown', db: 'crown', short: 'Crown Quest', name: 'Crown Quest', blurb: 'Pinball · win back the crown jewels', file: 'pinball.html', source: 'crown-quest', route: '/arcade/pinball',
    hiKey: 'cq_hi', colour: '#5B4BC4', online: true,
    howTo: 'Everything you need to know shows on the amber dot display above the table, and the book button opens a picture guide to every target. Ride the big wooden ramp up the middle and the Royal Ramp over the moat: both drop the ball back into an inlane. Royal Ramp rides spell KING, the orbits spell ORBIT. Knock down the five C-R-O-W-N shields to open the throne and lock a jewel; 2 jewels start Coronation Multiball. Spell K-E-Y to light the dragon\'s lair for quests; after your 1st, 3rd and 5th quest the dragon wakes up: hit it to beat it. Tap the left or right half to flip. Hold the right half to pull the plunger and let go to launch; swipe to nudge. On a keyboard: Z and M flip, Space launches.',
  },
  manor: {
    id: 'manor', db: 'manor', short: 'Manor', name: 'Hollow Manor', blurb: 'Haunted pinball · free three spirits by midnight', file: 'manor.html', source: 'hollow-manor', route: '/arcade/manor',
    hiKey: 'hm_hi', colour: '#2F8A63', online: true,
    howTo: 'Everything you need to know shows on the amber dot display above the table, and the book button opens a picture guide to every target. Ride the wooden bridge and the Manor wire ramp: both drop the ball back into an inlane. Knock down G-H-O-S-T to open the coffin and free a spirit. Flip the green side flipper on the left wall as the ball rolls by (or shoot the left lane) to ride the lift up to the crypt: a small table with its own flippers, a cauldron and three skulls. Hit all three skulls to free a spirit before the 25 second timer runs out. Spell B-O-O for more. Tap the left or right half to flip. Hold the right half to pull the plunger and let go to launch; swipe to nudge. On a keyboard: Z and M flip, Space launches.',
  },
  fossil: {
    id: 'fossil', db: 'volcano', short: 'Volcano', name: 'Volcano Expedition', blurb: 'Pinball · beat the lava raptor', file: 'volcano.html', source: 'volcano-expedition', route: '/arcade/volcano',
    hiKey: 've_hi', colour: '#C8681A', online: true,
    howTo: 'Everything you need to know shows on the amber dot display above the table, and the book button opens a picture guide to every target. Shoot the ramps and orbits to spell LAVA, BONE and ORBIT and start missions; drop the fossils to light the nest, 3 eggs hatch Raptor Multiball. Hit D-I-N-O to light the cave for more missions, and after your 1st, 3rd and 5th mission the raptor leaps onto the table: hit it to beat it. Tap the left or right half to flip (the side flippers move with them). Hold the right half to pull the plunger and let go to launch; swipe to nudge. On a keyboard: Z and M flip, Space launches.',
  },
  abyss: {
    id: 'abyss', db: 'abyss', short: 'Abyss', name: 'Abyss Dive', blurb: 'Deep-sea pinball · eleven lanes and a mini game', file: 'abyss.html', source: 'abyss-dive', route: '/arcade/abyss',
    hiKey: 'ad_hi', colour: '#1F7FA8', online: true,
    howTo: 'Everything you need to know shows on the amber dot display above the table, and the book button opens a picture guide to every target. Eleven lanes run across the top: loops come back down other lanes, lanes 3 and 9 are wire ramps that spell S-O-N-A-R, and every pass through lane 1 lights a letter of HARPOON. Lanes 5, 6 and 7 bring the ball onto the small upper flipper on the reef: lane 6 drops it in the SPECIAL door, which opens the gate to the mini game for 20 seconds; then the upper flipper sends the ball into the mini game on the top right, with its own two flippers, six pearls and a jackpot hole. Knock down the three drop targets to light the lock; two locks start Kraken Multiball. Tap the left or right half to flip (the left button also fires the upper flipper). Hold the right half to pull the plunger and let go to launch; swipe to nudge. On a keyboard: Z and M flip, Space launches.',
  },
  clockwork: {
    id: 'clockwork', db: 'clockwork', short: 'Clockwork', name: 'The Clockwork Conjurer', blurb: 'Steampunk pinball · bring back the inventor\'s diary', file: 'clockwork.html', source: 'clockwork-conjurer', route: '/arcade/clockwork',
    hiKey: 'cc_hi', colour: '#A8742A', online: true,
    howTo: 'Isadora the inventor is lost inside her own grimoire, and her clockwork dragon Cinder helps you bring her back. Shoot the lit Grimoire Vault to start a chapter (in Story it opens by itself after 8 seconds; in Arcade light it first with 3 crystals or 3 gear targets), then make the shots the glowing circles mark before the clock in the score panel runs out. The reactor in the middle charges as you hit the coils, the ramp and the loops: when it is full the Containment scoop opens, and two locks start Overload Multiball. Each chapter won brings back a page of her diary; chapter IV is a Midway Derby race, and after eight pages comes the Stillstorm finale. A lost ball only pauses the chapter: it goes on with the next ball. Story keeps your place on this device; Arcade plays every chapter from the start. Easy gives longer chapter clocks, Hard shorter ones. Tap the left or right half to flip (the right one also works the Gauntlet flipper). Hold PULL and let go to launch; swipe to nudge. On a keyboard: Z and / (or the two Shift keys) flip, hold Space to launch.',
  },
  derby: {
    id: 'derby', db: 'derby', short: 'Derby', name: 'Midway Derby', blurb: 'Funfair horse race · roll the ball, race the field', file: 'derby.html', source: 'midway-derby', route: '/arcade/derby',
    hiKey: 'derby_best', colour: '#C8202E', online: true, race: true,
    howTo: 'Roll the ball up the lane into the holes to move your horse: the outer holes are a walk (1 step), the inner ones a trot (2) and the middle one a gallop (3); a hole that blinks gold gives one step extra. First horse to the finish wins, so be quick. Pull down anywhere on the screen, move your finger left or right to aim, and let go: the further you pull, the harder the roll. Too soft and the ball rolls back over the bump; too hard and it jumps the holes. Three scoring rolls in a row make a hot streak that doubles your next hole.',
  },
};

export const RACE_LEVEL_NOTE: Record<Difficulty, string> = {
  easy: 'Slow rivals · shows where the ball stops',
  normal: 'Steady rivals',
  hard: 'Fast rivals',
};

/** A race time in seconds as 41.3s or 1:02.5. */
export const fmtRaceTime = (t: number): string => t >= 60 ? `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` : `${t.toFixed(1)}s`;

const hiKey = (table: PinballTable, level: Difficulty) => {
  const k = PINBALL_TABLES[table].hiKey;
  if (PINBALL_TABLES[table].race) return `${k}_${level}`;
  return level === 'normal' ? k : `${k}_${level}`;
};

/** The table keeps its own high score per level, in the same storage the app uses. */
export function pinballHigh(level: Difficulty, table: PinballTable = 'crown'): number {
  try { return Number(localStorage.getItem(hiKey(table, level))) || 0; } catch { return 0; }
}

export function pinballBest(table: PinballTable = 'crown'): number {
  if (PINBALL_TABLES[table].race) { const t = PINBALL_LEVELS.map((l) => pinballHigh(l, table)).filter((x) => x > 0); return t.length ? Math.min(...t) : 0; }
  return Math.max(...PINBALL_LEVELS.map((l) => pinballHigh(l, table)));
}

export const pinballUrl = (level: Difficulty, table: PinballTable = 'crown') => `${import.meta.env.BASE_URL}${PINBALL_TABLES[table].file}?level=${level}`;

/**
 * The Speed & skill games shown in the app, in order (shelf, Rankings, Profile).
 * Noam 2026-12-10: only The Clockwork Conjurer stays among the pinball tables; Crown Quest,
 * Hollow Manor, Volcano Expedition and Abyss Dive are kept in code but no longer listed.
 */
export const ARCADE_ORDER: PinballTable[] = ['clockwork', 'derby'];

/** How a Speed & skill game turns into contest points, in one or two sentences. */
export function contestNote(table: PinballTable): string {
  return PINBALL_TABLES[table].race
    ? 'Every race earns points and your best race of the day counts for the contest. A win is worth about 100, 200 or 300 points by level, a faster win up to half as much again; 2nd place earns 60%, 3rd 40%, and 4th to 6th 20%.'
    : 'Your best game of the day earns contest points. A typical game on this table (the middle score of everyone\'s games on that level this month) is worth 100, 200 or 300 points by level; bigger scores earn up to half as much again.';
}
