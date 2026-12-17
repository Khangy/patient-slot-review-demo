import { SOON_DAYS, type Board, type OpeningView } from '@/domain/board';
import { isFit } from '@/domain/matching';
import { daysBetween, TODAY } from '@/domain/dates';
import type { ToneName } from '@/components/ui';
import { onList } from './reasons';

// The slot rail (SR41): By Slot's left column, one row per cohort, most urgent first.
// 1. Expiring within 7 days (orange): an open cohort the sponsor releases to another site if it is
//    not filled by its date (SR42), soonest first.
// 2. Open (blue): "Open · no deadline" when none of them has a deadline; otherwise by deadline.
// 3. Reopens soon: on hold with a reopen date in the next 4 weeks.
// 4. Paused by sponsor · waiting to reopen (grey): on hold with no date (or a later one), shown
//    only when someone on this week's list fits it; the rest is one quiet count line.
// Full cohorts (no slot open when the snapshot ran) are in that count too.

export type RailGroupKey = 'expiring' | 'open' | 'reopens' | 'paused';

export const EXPIRING_DAYS = 7;

export interface RailRow {
  ov: OpeningView;
  /** days until the sponsor releases the slot (expiring and open rows with a deadline) */
  days?: number;
  /** patients on this week's list who fit it (reopens and paused rows) */
  fitters: string[];
}

export interface RailGroup {
  key: RailGroupKey;
  title: string;
  tone: ToneName;
  rows: RailRow[];
}

const byName = (a: RailRow, b: RailRow) => a.ov.short.localeCompare(b.ov.short, undefined, { numeric: true });

export function buildRail(board: Board): { groups: RailGroup[]; order: string[]; hidden: number; expiringSlots: number } {
  const list = onList(board);
  const rows: Record<RailGroupKey, RailRow[]> = { expiring: [], open: [], reopens: [], paused: [] };
  let hidden = 0;
  for (const ov of board.openings) {
    const o = ov.opening;
    const fitters = list.filter((v) => isFit(v.matchById[o.id])).map((v) => v.patient.id);
    if (o.state === 'open') {
      if (ov.openAtSnapshot <= 0) {
        hidden += 1;
        continue;
      }
      const days = o.expiresOn ? daysBetween(TODAY, o.expiresOn) : undefined;
      if (days !== undefined && days <= EXPIRING_DAYS) rows.expiring.push({ ov, days, fitters });
      else rows.open.push({ ov, days, fitters });
    } else if (o.opensOn && daysBetween(TODAY, o.opensOn) <= SOON_DAYS) {
      rows.reopens.push({ ov, fitters });
    } else if (fitters.length) {
      rows.paused.push({ ov, fitters });
    } else {
      hidden += 1;
    }
  }
  rows.expiring.sort((a, b) => (a.days ?? 0) - (b.days ?? 0) || byName(a, b));
  rows.open.sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999) || byName(a, b));
  rows.reopens.sort((a, b) => (a.ov.opening.opensOn ?? '').localeCompare(b.ov.opening.opensOn ?? '') || byName(a, b));
  // a paused cohort that is the only hope of someone with no slot this week comes first
  const noSlot = (r: RailRow) => (r.fitters.some((pid) => board.patientById[pid]?.group === 'no_slot') ? 0 : 1);
  rows.paused.sort((a, b) => noSlot(a) - noSlot(b) || byName(a, b));

  const anyDeadline = rows.open.some((r) => r.days !== undefined);
  const groups: RailGroup[] = (
    [
      { key: 'expiring', title: `Expiring within ${EXPIRING_DAYS} days`, tone: 'orange' },
      { key: 'open', title: anyDeadline ? 'Open' : 'Open · no deadline', tone: 'blue' },
      { key: 'reopens', title: 'Reopens soon', tone: 'teal' },
      { key: 'paused', title: 'Paused by sponsor · waiting to reopen', tone: 'grey' },
    ] as { key: RailGroupKey; title: string; tone: ToneName }[]
  )
    .map((g) => ({ ...g, rows: rows[g.key] }))
    .filter((g) => g.rows.length);
  return {
    groups,
    order: groups.flatMap((g) => g.rows.map((r) => r.ov.opening.id)),
    hidden,
    expiringSlots: rows.expiring.reduce((n, r) => n + r.ov.openAtSnapshot, 0),
  };
}
