/**
 * "Midnight Blue" design system palette.
 *
 * All keys from the previous palette are preserved (existing screens import them),
 * with values shifted to the new system, plus new tokens for the revamp.
 */

import type { Tier } from '../mmr/types';

export const colors = {
  // Core surfaces
  // Layer separation deliberately WIDENED (2026-08-13): the old ramp stepped
  // only ~3-4% per layer and the UI read flat next to WHOOP-class dark apps.
  // Background stays near-black; each layer above it jumps harder.
  background: '#0B0C10', // darkest base
  surface: '#15181F', // cards
  surfaceHero: '#1B1F2A', // the one hero card on a screen
  surface2: '#242936', // inner panels, inputs, inactive segments
  tabBar: '#101218',
  divider: 'rgba(255,255,255,0.09)', // hairline dividers
  borderCard: 'rgba(255,255,255,0.08)', // 1px card border
  dashedBorder: '#3A4152', // dashed/empty affordance border

  // Status pill backgrounds
  pillNoLog: '#242936',

  // Text
  textPrimary: '#F2F4F8',
  textSecondary: '#A0AABC',
  textMuted: '#7A8498',
  track: 'rgba(255,255,255,0.22)', // bar track over the rank color
  onWash: 'rgba(255,255,255,0.9)', // quiet text over the rank color, where gray would sink
  faint: '#3A4152', // faint/disabled text + inactive marks

  markOff: '#343B4B', // an unlit mark in a grid, dial or bar

  // Accent: bone. Buttons and "you". Color is kept for meaning
  // (green done, gold rank, red at risk), so the accent has no hue.
  primary: '#F2EDE4',
  onPrimary: '#0B0C10', // text and icons on the accent
  primaryTint: 'rgba(242,237,228,0.12)', // tinted accent background
  primaryOnDark: '#F2EDE4', // accent text on dark (e.g. "You" row)

  // Status colors
  success: '#33D573',
  successTint: 'rgba(51,213,115,0.15)',
  warning: '#F5A623',
  rankGold: '#E9B542', // rank/season gold (distinct from warning)
  danger: '#FF5D5D',
  dangerTint: 'rgba(255,93,93,0.14)',

  // Avatar ring / status colors (Team Today)
  ringLogged: '#F2EDE4', // bone — logged today, no active streak
  ringNotLogged: '#2A2E38', // neutral gray
  ringStreakLeader: '#E9B542', // gold — group's #1 streak
  ringStreak: '#33D573', // green — on an active streak
  ringDanger: '#FF5D5D', // red — at risk of losing MP this week (nudge them)
  riskDot: '#FF5D5D', // red
} as const;

/**
 * The color of each rank. `start` is the bright one (marks, pips, the ladder),
 * `end` the deep one (the page wash), `numeral` is ink on the rank card.
 */
export const tierColors: Record<Tier, { start: string; end: string; numeral: string }> = {
  Iron: { start: '#9A9A96', end: '#75756F', numeral: '#22221F' },
  Bronze: { start: '#D0A878', end: '#8F6B3E', numeral: '#2E1F0C' },
  Silver: { start: '#DFE5EE', end: '#9AA3B2', numeral: '#2A2F38' },
  Gold: { start: '#F2D879', end: '#C99B30', numeral: '#3D2C05' },
  Platinum: { start: '#8FE8D4', end: '#4DB3A0', numeral: '#0C2E28' },
  Diamond: { start: '#7FB8FF', end: '#3E6FD6', numeral: '#0A1E42' },
  Master: { start: '#C9A6FF', end: '#8B5CD6', numeral: '#22103F' },
  // Black and gold, like its plate. Redder than Gold, so the two never read as one rank.
  Challenger: { start: '#E8A020', end: '#A86A08', numeral: '#E9B542' },
};

/** The rank card's metal. Challenger's is black: a black page wash or mark would not show, so only the card is. */
export const tierMetal: typeof tierColors = {
  ...tierColors,
  Challenger: { start: '#34333A', end: '#101014', numeral: '#E9B542' },
};
