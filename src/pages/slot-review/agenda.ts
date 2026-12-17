import { GROUP_ORDER, type Board, type PatientGroup, type PatientView } from '@/domain/board';
import type { Pairing } from '@/domain/types';
import { GROUP } from '@/components/statusMeta';
import type { ToneName } from '@/components/ui';
import { openStepsFor, type StepsFor } from './boardUi';

// The patient list (SR34): live groups by where each patient stands in the plan (Recommended,
// Provisionally matched, Confirmed, In progress, Alternate, Declined, No open slot fits this
// week), only the groups with someone in them, each with its count. Inside a group, and for
// Patient N of M, previous / next and J / K, the walk order frozen at the snapshot (SR16, SR44):
// a decision moves a patient to another group, never to another place in the walk.

export interface ListGroup {
  key: PatientGroup;
  title: string;
  tone: ToneName;
  items: PatientView[];
}

/** Steps open on a confirmed match (a provisional match's steps open at Finish, SR18). */
export function liveSteps(board: Board, pairings: Pairing[]): Pairing[] {
  return pairings.filter((pr) => pr.status !== 'dismissed' && !board.isPending(pr));
}

export function buildPatientList(
  board: Board,
  opts: { query: string; stepsFor: StepsFor; nameOf: (id: string) => string; keep?: string | null },
): { groups: ListGroup[]; order: string[] } {
  const q = opts.query.trim().toLowerCase();
  const matches = (v: PatientView) => {
    if (opts.stepsFor !== 'everyone') {
      const pr = v.fixedPairing;
      if (!pr || board.isPending(pr) || !openStepsFor(pr, opts.stepsFor).length) return false;
    }
    if (!q) return true;
    const p = v.patient;
    return `${p.first} ${p.last} ${p.last}, ${p.first} ${p.mrn} ${opts.nameOf(p.id)}`.toLowerCase().includes(q);
  };
  const order = board.agendaOrder
    .map((e) => board.patientById[e.patientId])
    // the selected patient stays listed while a search would hide them
    .filter((v) => !!v?.agenda && !!v.group && (matches(v) || v.patient.id === opts.keep));
  const groups = GROUP_ORDER.map((key) => ({ key, title: GROUP[key].title, tone: GROUP[key].tone, items: order.filter((v) => v.group === key) })).filter(
    (g) => g.items.length,
  );
  return { groups, order: order.map((v) => v.patient.id) };
}
