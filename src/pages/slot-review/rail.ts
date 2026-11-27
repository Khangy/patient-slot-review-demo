import { isOpeningSoon, type Board } from '@/domain/board';
import type { DemoState, Trial } from '@/domain/types';
import { fmtShort } from '@/domain/dates';

// The trial rail (SR19): By trial's left column, in place of the agenda. Tabs did not scale past
// a handful of trials; a site can run 20 or more. Four groups, so the room sees today's trials
// first and the rest stays out of the way:
// 1. On today's agenda: a proposal, or a free open slot an agenda patient fits (and any trial
//    the snapshot proposed in or the room decided in, so a trial does not jump away once done).
//    Undecided first, each by name.
// 2. Open, nobody proposed.
// 3. Opening soon: dated openings in the next 4 weeks only.
// 4. Full / on hold (collapsed at first).

export type RailGroupKey = 'agenda' | 'open' | 'soon' | 'full';

export interface RailRow {
  trial: Trial;
  openNow: number;
  proposed: number;
  free: number;
  /** On today's agenda with something left to decide: a proposal, or a free slot an agenda patient could take */
  undecided: boolean;
  /** for a trial with nothing open: "Opens Dec 1", "Full", "On hold, no date" */
  note?: string;
}

export interface RailGroup {
  key: RailGroupKey;
  title: string;
  rows: RailRow[];
}

export const RAIL_TITLE: Record<RailGroupKey, string> = {
  agenda: "On today's agenda",
  open: 'Open, nobody proposed',
  soon: 'Opening soon',
  full: 'Full / on hold',
};

const KEYS: RailGroupKey[] = ['agenda', 'open', 'soon', 'full'];

const byName = (a: RailRow, b: RailRow) => a.trial.short.localeCompare(b.trial.short, undefined, { numeric: true });

export function buildRail(
  board: Board,
  state: Pick<DemoState, 'trials' | 'pairings' | 'snapshot' | 'meeting'>,
  query: string,
  keep?: string | null,
): { groups: RailGroup[]; order: string[]; total: number } {
  const q = query.trim().toLowerCase();
  const agenda = board.agendaOrder.map((e) => board.patientById[e.patientId]).filter((v) => v?.agenda && !v.removing);
  const toDecide = agenda.filter((v) => v.agenda!.bucket === 'decide');
  const m = state.meeting;
  const atMeeting = (at: string) => at >= m.snapshotAt && (m.status === 'open' || !m.finishedAt || at <= m.finishedAt);
  // an agenda patient who could take a free slot: theirs from the snapshot's line, or a fit (not one the room dismissed)
  const dismissed = (pid: string, oid: string) => board.openingById[oid]?.candidates.some((c) => c.patientId === pid && c.status === 'dismissed');
  const takes = (oid: string, who: typeof agenda) =>
    who.some((v) => v.agenda!.freeOpeningIds.includes(oid) || (v.possibleNow.includes(oid) && !dismissed(v.patient.id, oid)));

  const rows: Record<RailGroupKey, RailRow[]> = { agenda: [], open: [], soon: [], full: [] };
  for (const trial of state.trials) {
    const text = `${trial.short} ${trial.title} ${trial.nct} ${trial.sponsor}`.toLowerCase();
    if (q && !text.includes(q) && trial.id !== keep) continue;
    const ovs = board.openings.filter((o) => o.trial.id === trial.id);
    const oids = new Set(ovs.map((o) => o.opening.id));
    const openNow = ovs.reduce((n, o) => n + o.openNow, 0);
    const proposed = ovs.reduce((n, o) => n + o.proposed.length, 0);
    const free = ovs.reduce((n, o) => n + o.unfilled, 0);
    const freeForAgenda = ovs.some((o) => o.unfilled > 0 && takes(o.opening.id, agenda));
    const freeToDecide = ovs.some((o) => o.unfilled > 0 && takes(o.opening.id, toDecide));
    const touchedToday =
      state.snapshot.proposals.some((x) => oids.has(x.openingId)) || state.pairings.some((pr) => oids.has(pr.openingId) && atMeeting(pr.decidedAt));
    const row: RailRow = { trial, openNow, proposed, free, undecided: proposed > 0 || freeToDecide };

    if (proposed > 0 || freeForAgenda || touchedToday) {
      rows.agenda.push(row);
    } else if (openNow > 0) {
      rows.open.push(row);
    } else {
      const soon = board.nearFuture.filter((n) => oids.has(n.openingId) && isOpeningSoon(n)).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))[0];
      if (soon?.date) {
        rows.soon.push({ ...row, note: `Opens ${fmtShort(soon.date)}` });
      } else {
        const full = ovs.some((o) => o.opening.state === 'open');
        const dates = ovs.filter((o) => o.opening.state === 'on_hold' && o.opening.opensOn).map((o) => o.opening.opensOn!).sort();
        const onHold = ovs.some((o) => o.opening.state === 'on_hold');
        const hold = onHold ? (dates.length ? `On hold until ${fmtShort(dates[0])}` : 'On hold, no date') : '';
        rows.full.push({ ...row, note: [full ? 'Full' : '', hold].filter(Boolean).join(' · ') });
      }
    }
  }
  rows.agenda.sort((a, b) => Number(b.undecided) - Number(a.undecided) || byName(a, b));
  rows.open.sort(byName);
  rows.soon.sort(byName);
  rows.full.sort(byName);
  const groups = KEYS.filter((k) => rows[k].length).map((k) => ({ key: k, title: RAIL_TITLE[k], rows: rows[k] }));
  const order = groups.flatMap((g) => g.rows.map((r) => r.trial.id));
  return { groups, order, total: order.length };
}
