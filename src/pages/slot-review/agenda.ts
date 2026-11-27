import type { Board, PatientView } from '@/domain/board';
import type { UserId } from '@/domain/types';
import { member } from '@/domain/names';
import { openStepsFor, type AgendaFilter, type StepsFor } from './boardUi';

// The meeting agenda (SR11, SR12, SR16): one shared order for the projected screen, frozen when
// the meeting opened. Physicians alphabetically, then "No physician" last; inside a group the
// order of the snapshot (To decide, Blocked, In progress, each by last name). Decisions change a
// row's chip and bucket, never its place, so previous / next never skips anyone.

export interface AgendaGroup {
  key: string;
  /** null: the "No physician" group */
  physicianId: UserId | null;
  title: string;
  items: PatientView[];
  toDecide: number;
}

export function buildAgenda(
  board: Board,
  opts: { filter: AgendaFilter; query: string; stepsFor: StepsFor; nameOf: (id: string) => string; keep?: string | null },
): { groups: AgendaGroup[]; order: string[] } {
  const q = opts.query.trim().toLowerCase();
  // filters work on the live bucket
  const matches = (v: PatientView) => {
    if (opts.filter !== 'all' && v.agenda!.bucket !== opts.filter) return false;
    if (opts.stepsFor !== 'everyone' && !(v.fixedPairing && openStepsFor(v.fixedPairing, opts.stepsFor).length)) return false;
    if (!q) return true;
    const p = v.patient;
    return `${p.first} ${p.last} ${p.last}, ${p.first} ${p.mrn} ${opts.nameOf(p.id)}`.toLowerCase().includes(q);
  };

  const groups: AgendaGroup[] = [];
  for (const e of board.agendaOrder) {
    const v = board.patientById[e.patientId];
    // the selected patient stays in the list after a decision moves them out of the filter
    if (!v?.agenda || !(matches(v) || v.patient.id === opts.keep)) continue;
    const k = e.group ?? 'none';
    let g = groups.find((x) => x.key === k);
    if (!g) {
      g = { key: k, physicianId: e.group, title: e.group ? member(e.group).short : 'No physician', items: [], toDecide: 0 };
      groups.push(g);
    }
    g.items.push(v);
  }
  for (const g of groups) g.toDecide = g.items.filter((v) => v.agenda!.bucket === 'decide').length;
  return { groups, order: groups.flatMap((g) => g.items.map((v) => v.patient.id)) };
}

/** The open-now slots that apply to a patient: their proposal or held slot, the rest of their queue, and what else fits. */
export function openingsForPatient(board: Board, patientId: string): { theirs: string[]; queued: string[]; fits: string[]; all: string[] } {
  const pv = board.patientById[patientId];
  if (!pv) return { theirs: [], queued: [], fits: [], all: [] };
  const isOpen = (oid: string) => board.openingById[oid]?.opening.state === 'open';
  const d = pv.decision;
  const theirs = d && d.kind !== 'dismissed' && isOpen(d.openingId) ? [d.openingId] : [];
  const queued = pv.patient.queue.map((e) => e.openingId).filter((oid) => isOpen(oid) && !theirs.includes(oid));
  const fits = pv.possibleNow.filter((oid) => !theirs.includes(oid) && !queued.includes(oid));
  return { theirs, queued, fits, all: [...theirs, ...queued, ...fits] };
}

/** "first", "2nd", "3rd": a place in line, in a sentence. */
export const placeInLine = (n: number) => (n === 1 ? 'first' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);

export interface ForOpening {
  /** committed, pre-screening or screening here */
  holding: string[];
  proposed: string[];
  nextInLine: string[];
  /** queued and a fit, but proposed or committed elsewhere, waiting, or dismissed */
  queued: string[];
  /** on the agenda, a fit, not queued here */
  fits: string[];
  notEligible: string[];
}

/** The patients who apply to a slot: who holds it, the proposals, next in line, the rest queued, who fits. */
export function patientsForOpening(board: Board, openingId: string): ForOpening {
  const ov = board.openingById[openingId];
  if (!ov) return { holding: [], proposed: [], nextInLine: [], queued: [], fits: [], notEligible: [] };
  const by = (...st: string[]) => ov.candidates.filter((c) => st.includes(c.status)).map((c) => c.patientId);
  return {
    holding: [...new Set([...ov.fixed.map((f) => f.patientId), ...by('accepted', 'pre_screening', 'screening')])],
    proposed: by('proposed'),
    nextInLine: by('next_in_line'),
    queued: by('proposed_elsewhere', 'committed_elsewhere', 'queued', 'dismissed'),
    fits: ov.fitNotQueued.filter((pid) => !!board.patientById[pid]?.inReview),
    notEligible: by('not_eligible'),
  };
}
