import type { AgendaEntry, DemoState, HeldStatus, Meeting, Opening, Pairing, Patient, PendingRemoval, PlaceReason, Snapshot, Step, Trial, UserId } from './types';
import { isFit, matchPatient, type Match } from './matching';
import { daysBetween, fmtShort, TODAY } from './dates';
import { labelFor, member, openingFull, openingShort, ordinal } from './names';
import { makeSolver } from './optimizer';

// Everything the Patient Slot Review board and the patient pages derive from the demo state.
// computeBoard is pure: the store memoizes it, so every change (commit, dismiss, queue, re-check)
// flows to the agenda, the detail and the patient pages at once.
//
// The optimizer is the app's (optimizer.ts): the Interest List is a set, not a ranking. Every
// queued slot the patient fits counts the same, the plan seats as many patients as it can, and
// only ties go to whoever entered the pool first. Committed, pre-screening and screening
// pairings keep their slots and take the patient out of the pool. Next in line for an opening is
// who would get a slot if one of its offers fell through, from the same re-solve the app uses
// for backfill.
//
// Run snapshot freezes that plan for the meeting (SR13). With a snapshot the board does not
// re-solve: it reads the snapshot's proposals and next in line, minus what the room has decided
// since (a dismissal, a slot taken by hand, a patient committed elsewhere). A slot freed that way
// stays free until someone commits the next in line or places a patient by hand; the next
// snapshot plans it again. Without a snapshot (Run snapshot itself) the optimizer solves live.
//
// The meeting also freezes its agenda (SR16): who is on it and in what order, recorded when the
// meeting opens. Statuses and buckets stay live; the list and its order do not move. Remove from
// review is a pending decision (SR14): until Finish meeting the patient stays listed, and their
// slots are freed for the meeting the same way a dismissal frees one.
//
// Kept from the demo's design, not the app: a dismissed pairing is never proposed again (the
// app's reject leaves the patient in the pool, so its next run may propose the same pairing).

export type CandidateStatus =
  | 'accepted'
  | 'pre_screening'
  | 'screening'
  | 'proposed'
  | 'next_in_line'
  /** proposed for another slot, not decided yet */
  | 'proposed_elsewhere'
  /** committed, pre-screening or screening for another slot */
  | 'committed_elsewhere'
  | 'queued'
  | 'dismissed'
  | 'not_eligible';

export interface Candidate {
  patientId: string;
  status: CandidateStatus;
  /** next_in_line: 1 = first to get a slot here if an offer falls through */
  inLine?: number;
  elsewhereOpeningId?: string;
  match: Match;
  blocked: boolean;
}

export interface OpeningView {
  trial: Trial;
  opening: Opening;
  short: string; // "SPX-201 › Arm A2"
  full: string; // "SPX-201 › Part 2 › Cohort A › Arm A2"
  /** open slots before this meeting's proposals (0 while on hold) */
  openNow: number;
  /** committed / pre-screening / screening pairings holding a slot here */
  fixed: Pairing[];
  proposed: string[];
  /** who would get a slot here if one of its offers fell through, first in line first */
  nextInLine: string[];
  /** proposals, then next in line, then everyone else queued, then not eligible */
  candidates: Candidate[];
  /** patients (seeking or undeclared) who fit but are not queued here */
  fitNotQueued: string[];
  watching: string[];
  /** queued candidates left with no slot anywhere if this goes as proposed */
  blocks: string[];
  /** open slots nobody is proposed for */
  unfilled: number;
}

export type BlockedReason = 'no_slot_in_opening' | 'seats_taken' | 'no_longer_eligible' | 'dismissed' | 'nothing_fits';

/** In line for a slot if an offer there falls through (1 = first). */
export interface InLine {
  openingId: string;
  n: number;
}

export interface Blocked {
  patientId: string;
  reason: BlockedReason;
  label: string; // chip text
  /** the reason in one line, leading the patient's detail */
  headline: string;
  /** shorter, for the agenda row */
  short: string;
  detail: string; // one sentence, no patient names (the UI adds them in the board's name mode)
  openingIds: string[];
  /** open now, the patient fits, but it is not on their Interest List */
  hintOpeningIds: string[];
  /** seats_taken: who holds the proposals in those openings */
  aheadIds?: string[];
  /** seats_taken: their best place in line if an offer falls through */
  inLine?: InLine;
  /** seats_taken: every slot they are in line for, best place first */
  inLineAll?: InLine[];
  pairing?: Pairing; // dismissed
}

export type DecisionKind = 'proposed' | HeldStatus | 'dismissed';

export interface Decision {
  key: string;
  kind: DecisionKind;
  patientId: string;
  openingId: string;
  pairing?: Pairing;
}

/**
 * What may open (SR4, SR23). Only a dated opening within 4 weeks is "Opening soon"; the rest is
 * "On hold". A slot held for consent may reopen if consent is not reached ("Held for consent").
 */
export interface NearFutureItem {
  id: string;
  openingId: string;
  kind: 'opens_on' | 'no_date' | 'consent' | 'may_return';
  date?: string;
  slots: number;
  title: string; // "Opens Dec 1" | "On hold, no date set" | "1 slot may reopen Nov 19 if consent is not reached"
  note: string;
  /** consent: the committed pairing whose slot may reopen */
  heldForPatientId?: string;
  waiting: { patientId: string; why: 'queued' | 'watching' | 'fits' }[];
  /** patients who fit but already have a proposal or a held slot elsewhere */
  placedElsewhere: number;
}

export type BoardStatus = 'slot_accepted' | 'pre_screening' | 'screening' | 'seeking' | 'near_future' | 'no_possible' | 'not_queued';

/**
 * Who the meeting walks (Nov 24 decision), with the Decided bucket of the Nov 25 round (SR17):
 * - To decide: seeking, no slot yet, with an open option: a proposal, a free slot they fit, or
 *   (nothing queued) open slots they fit.
 * - Blocked: queued, or added by hand, but the snapshot has no slot for them.
 * - In progress: pre-screening or screening (and a slot committed at an earlier meeting, still
 *   waiting for consent).
 * - Decided: what the room decided at this meeting: committed to offer, placed by hand,
 *   dismissed, removing at Finish. Also anyone the frozen agenda lists who left it since.
 */
export type AgendaStatus =
  | 'proposed'
  | 'slot_free'
  | 'not_queued'
  | 'blocked'
  /** committed at an earlier meeting, consent not reached yet */
  | 'committed'
  | 'pre_screening'
  | 'screening'
  /** committed to offer at this meeting */
  | 'committed_now'
  /** placed by hand at this meeting */
  | 'placed_now'
  /** a proposal dismissed at this meeting, and no other option now */
  | 'dismissed'
  /** Remove from review, pending until Finish meeting */
  | 'removing'
  /** removed when the meeting finished */
  | 'removed'
  /** on the frozen agenda, but off it now (status changed outside the meeting) */
  | 'left';
export type AgendaBucket = 'decide' | 'blocked' | 'progress' | 'decided';

export const AGENDA_BUCKET: Record<AgendaStatus, AgendaBucket> = {
  proposed: 'decide',
  slot_free: 'decide',
  not_queued: 'decide',
  blocked: 'blocked',
  committed: 'progress',
  pre_screening: 'progress',
  screening: 'progress',
  committed_now: 'decided',
  placed_now: 'decided',
  dismissed: 'decided',
  removing: 'decided',
  removed: 'decided',
  left: 'decided',
};

export interface AgendaInfo {
  status: AgendaStatus;
  bucket: AgendaBucket;
  /** open slots they fit that nobody is proposed for (a dismissal or a placement freed them) */
  freeOpeningIds: string[];
}

export interface PatientView {
  patient: Patient;
  matches: Match[];
  matchById: Record<string, Match>;
  /** on the meeting agenda */
  inReview: boolean;
  /** undefined: not on the agenda */
  agenda?: AgendaInfo;
  /** the physician group the frozen agenda lists them under (may differ from their main physician now) */
  listedGroup?: UserId | null;
  /** Remove from review, pending until Finish meeting */
  removing?: PendingRemoval;
  /** proposals dismissed at this meeting, newest first */
  dismissedHere: Pairing[];
  possibleNow: string[]; // opening ids
  possibleSoon: string[]; // near-future item ids
  decision?: Decision;
  blocked?: Blocked;
  boardStatus: BoardStatus;
  fixedPairing?: Pairing;
  openStep?: { pairing: Pairing; step: Step };
  /** pool seniority: the earliest queue date among the slots they fit; breaks ties only */
  inPoolSince?: string;
}

export interface Board {
  openings: OpeningView[];
  openingById: Record<string, OpeningView>;
  patients: PatientView[];
  patientById: Record<string, PatientView>;
  decisions: Decision[];
  blocked: Blocked[];
  nearFuture: NearFutureItem[];
  proposals: { patientId: string; openingId: string }[];
  /** the meeting's agenda in walking order: frozen at the snapshot, then anyone added since at the end of their group (SR16) */
  agendaOrder: AgendaEntry[];
  /** the agenda's filter chips and the view switch */
  counts: {
    agenda: number;
    decide: number;
    blocked: number;
    progress: number;
    decided: number;
    openNow: number;
    /** slots in openings with a date in the next 4 weeks (dated only) */
    openingSoon: number;
    /** slots in openings on hold with no date, or a date further out */
    onHold: number;
    /** committed slots that may reopen if consent is not reached */
    heldForConsent: number;
  };
  /** decided at this meeting (since the snapshot, up to Finish meeting) */
  sinceSnapshot: { committed: number; placed: number; dismissed: number; removing: number; removed: number };
}

/** "Opening soon" reaches 4 weeks ahead; further out (or no date) is "On hold". */
export const SOON_DAYS = 28;
export const isOpeningSoon = (n: NearFutureItem) => n.kind === 'opens_on' && !!n.date && daysBetween(TODAY, n.date) <= SOON_DAYS;

const BUCKET_ORDER: AgendaBucket[] = ['decide', 'blocked', 'progress', 'decided'];

/** A physician's last name, for the A to Z order of the agenda's groups. */
export const physicianLast = (id: UserId) => member(id).name.split(' ').slice(-1)[0];

/** Physician groups A to Z by last name, "No physician" last. */
export function compareGroups(a: UserId | null, b: UserId | null): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return physicianLast(a).localeCompare(physicianLast(b));
}

/** The agenda as a new meeting freezes it: physician groups A to Z, No physician last; inside a group by bucket, then name. */
export function orderAgenda(views: PatientView[]): AgendaEntry[] {
  return views
    .filter((v) => v.agenda)
    .sort(
      (a, b) =>
        compareGroups(a.patient.mainPhysicianId, b.patient.mainPhysicianId) ||
        BUCKET_ORDER.indexOf(a.agenda!.bucket) - BUCKET_ORDER.indexOf(b.agenda!.bucket) ||
        a.patient.last.localeCompare(b.patient.last) ||
        a.patient.first.localeCompare(b.patient.first),
    )
    .map((v) => ({ patientId: v.patient.id, group: v.patient.mainPhysicianId }));
}

/** Adds a patient at the end of their physician's group; a group not listed yet goes where A to Z puts it. */
export function insertInGroup(list: AgendaEntry[], entry: AgendaEntry): AgendaEntry[] {
  if (list.some((e) => e.patientId === entry.patientId)) return list;
  let last = -1;
  list.forEach((e, k) => {
    if (e.group === entry.group) last = k;
  });
  if (last >= 0) {
    list.splice(last + 1, 0, entry);
  } else {
    const at = list.findIndex((e) => compareGroups(e.group, entry.group) > 0);
    list.splice(at < 0 ? list.length : at, 0, entry);
  }
  return list;
}

const HELD: string[] = ['accepted', 'pre_screening', 'screening'];
export const isHeld = (pr: Pairing): boolean => HELD.includes(pr.status);

const DISMISS_LABEL: Record<string, string> = {
  patient_declined: 'Patient declined',
  not_a_fit: 'Not a fit on review',
  wrong_timing: 'Wrong timing, keep for later',
  other: 'Other',
};
export const dismissReasonLabel = (r?: string) => (r ? DISMISS_LABEL[r] ?? r : '');

export const PLACE_REASONS: { value: PlaceReason; label: string }[] = [
  { value: 'clinical_urgency', label: 'Clinical urgency' },
  { value: 'patient_preference', label: 'Patient preference' },
  { value: 'pi_decision', label: 'PI decision' },
  { value: 'other', label: 'Other' },
];
export const placeReasonLabel = (r?: string) => PLACE_REASONS.find((x) => x.value === r)?.label ?? r ?? '';

const key = (patientId: string, openingId: string) => `${patientId}|${openingId}`;

/** Next-in-line names per opening, as the app computes backfill (it stores 2 per seat). */
const BACKFILL_DEPTH = 2;

type BoardInput = Pick<DemoState, 'patients' | 'trials' | 'pairings'> & { snapshot?: Snapshot; meeting?: Meeting };

export function computeBoard(state: BoardInput): Board {
  const { patients, trials, snapshot, meeting } = state;
  // Remove from review waits for Finish meeting (SR14). Until then the patient is out of the pool
  // and their slots are freed for the meeting, the same way a dismissal frees one.
  const removals = meeting?.status === 'open' ? meeting.removals ?? [] : [];
  const leaving = new Set(removals.map((r) => r.patientId));
  const pairings = state.pairings.filter((pr) => !leaving.has(pr.patientId));
  // "At this meeting": from the snapshot to Finish meeting
  const snapAt = meeting?.snapshotAt ?? snapshot?.at;
  const finishedAt = meeting?.status === 'finished' ? meeting.finishedAt : undefined;
  const atThisMeeting = (at: string) => !!snapAt && at >= snapAt && (!finishedAt || at <= finishedAt);
  const frozen = meeting?.agenda;
  const listedGroup = new Map((frozen ?? []).map((e) => [e.patientId, e.group]));
  const removedAtFinish = new Set(meeting?.status === 'finished' ? (meeting.removals ?? []).map((r) => r.patientId) : []);
  const openingPairs = trials.flatMap((trial) => trial.openings.map((opening) => ({ trial, opening })));
  const openingOf = (id: string) => openingPairs.find((x) => x.opening.id === id);

  // matches
  const matchesBy: Record<string, Record<string, Match>> = {};
  const matchLists: Record<string, Match[]> = {};
  for (const p of patients) {
    const list = matchPatient(p, trials);
    matchLists[p.id] = list;
    matchesBy[p.id] = Object.fromEntries(list.map((m) => [m.openingId, m]));
  }
  const matchOf = (pid: string, oid: string) => matchesBy[pid]?.[oid];

  // Pool seniority, as the app reads it: the earliest of the patient's queued rows that are
  // still a fit (eligible or pending review). It only ever breaks ties.
  const inPoolSince = (p: Patient): string | undefined =>
    p.queue
      .filter((e) => isFit(matchOf(p.id, e.openingId)))
      .map((e) => e.queuedOn)
      .sort()[0] ?? p.queue.map((e) => e.queuedOn).sort()[0];
  const bySeniority = (a: Patient, b: Patient): number => {
    const da = inPoolSince(a) ?? '9999';
    const db = inPoolSince(b) ?? '9999';
    if (da !== db) return da < db ? -1 : 1;
    return a.last.localeCompare(b.last) || a.id.localeCompare(b.id);
  };

  // pairings
  const fixed = pairings.filter(isHeld);
  const fixedByPatient = Object.fromEntries(fixed.map((pr) => [pr.patientId, pr]));
  const dismissedPairings = pairings.filter((pr) => pr.status === 'dismissed');
  const dismissedKeys = new Set(dismissedPairings.map((pr) => key(pr.patientId, pr.openingId)));

  // capacity
  const openNow: Record<string, number> = {};
  for (const { opening } of openingPairs) {
    const held = opening.externalHolds.length + fixed.filter((pr) => pr.openingId === opening.id).length;
    openNow[opening.id] = opening.state === 'open' ? Math.max(0, opening.slotsTotal - held) : 0;
  }

  // The pool: seeking patients without a held slot, with every open slot they are queued for
  // and fit (in any order: the Interest List is a set).
  const wantsOf = (p: Patient) =>
    p.queue
      .map((e) => e.openingId)
      .filter((oid) => openNow[oid] > 0 && isFit(matchOf(p.id, oid)) && !dismissedKeys.has(key(p.id, oid)));
  const placeable = patients.filter((p) => p.status === 'seeking' && !leaving.has(p.id) && p.queue.length > 0 && !fixedByPatient[p.id]).sort(bySeniority);

  const assignment: Record<string, string> = {};
  let nextInLineOf: (oid: string) => string[];

  if (snapshot) {
    // ── the meeting snapshot, frozen (SR13) ──
    // A proposal stays while the patient is still in the pool for it (seeking, no slot held,
    // queued, a fit, not dismissed) and the opening still has a slot nobody else took.
    const byId = Object.fromEntries(patients.map((p) => [p.id, p]));
    const taken: Record<string, number> = {};
    for (const x of snapshot.proposals) {
      const p = byId[x.patientId];
      if (!p || assignment[p.id] || !placeable.includes(p) || !wantsOf(p).includes(x.openingId)) continue;
      if ((taken[x.openingId] ?? 0) >= openNow[x.openingId]) continue;
      taken[x.openingId] = (taken[x.openingId] ?? 0) + 1;
      assignment[p.id] = x.openingId;
    }
    // next in line, from the snapshot's backfill: still in the pool, still wanting it, no proposal
    nextInLineOf = (oid) =>
      (snapshot.nextInLine?.[oid] ?? []).filter((pid) => {
        const p = byId[pid];
        return !!p && !assignment[pid] && placeable.includes(p) && wantsOf(p).includes(oid);
      });
  } else {
    // ── live: the app's optimizer ──
    const pool = placeable.map((p) => ({ p, wants: wantsOf(p) })).filter((x) => x.wants.length > 0);
    // One column per open slot, in trial order. An opening never needs more columns than patients
    // who want it (the playground's cap): the plan is the same, the solve is smaller.
    const seats: { openingId: string; trialId: string }[] = [];
    for (const { trial, opening } of openingPairs) {
      const want = pool.filter((x) => x.wants.includes(opening.id)).length;
      for (let k = 0; k < Math.min(openNow[opening.id], want); k++) seats.push({ openingId: opening.id, trialId: trial.id });
    }
    const solve = makeSolver({
      fits: pool.map((x) => seats.map((s) => x.wants.includes(s.openingId))),
      seniority: pool.map((x) => Date.parse(inPoolSince(x.p) ?? '9999-12-31')),
      slotGroups: seats.map((s) => s.trialId),
    });
    const plan = solve();
    plan.forEach((j, i) => {
      if (j >= 0) assignment[pool[i].p.id] = seats[j].openingId;
    });

    // Next in line, from the app's backfill re-solve: take one proposed patient out of the trial
    // and re-solve; whoever gets a slot then and has none now is next in line, then the one after.
    // (The app keeps the patient who lands in that exact seat; with several identical slots in
    // one opening that can be someone already proposed there, so the board reads it per opening.)
    const lineRank: Record<string, Record<string, number>> = {};
    const unplaced = (i: number) => plan[i] < 0;
    plan.forEach((j, occupant) => {
      if (j < 0) return;
      const oid = seats[j].openingId;
      const banned = new Set<number>([occupant]);
      for (let k = 1; k <= BACKFILL_DEPTH; k++) {
        const cf = solve({ banned, group: seats[j].trialId });
        const next = cf.findIndex((sj, i) => sj >= 0 && seats[sj].openingId === oid && !banned.has(i) && unplaced(i));
        if (next < 0) break;
        const pid = pool[next].p.id;
        const ranks = (lineRank[oid] ??= {});
        ranks[pid] = Math.min(ranks[pid] ?? k, k);
        banned.add(next);
      }
    });
    const order = new Map(pool.map((x, i) => [x.p.id, i]));
    nextInLineOf = (oid) =>
      Object.entries(lineRank[oid] ?? {})
        .sort(([a, ra], [b, rb]) => ra - rb || (order.get(a) ?? 0) - (order.get(b) ?? 0))
        .map(([pid]) => pid);
  }

  const proposals = placeable.filter((p) => assignment[p.id]).map((p) => ({ patientId: p.id, openingId: assignment[p.id] }));
  const proposedCount = (oid: string) => proposals.filter((x) => x.openingId === oid).length;
  const unfilledOf = (oid: string) => Math.max(0, openNow[oid] - proposedCount(oid));

  // possible slots now
  const possibleNowOf = (p: Patient) =>
    openingPairs
      .filter(({ opening }) => opening.state === 'open' && openNow[opening.id] > 0 && isFit(matchOf(p.id, opening.id)))
      .map(({ opening }) => opening.id);

  // near future
  const nearFuture: NearFutureItem[] = [];
  const seekingLike = (p: Patient) => (p.status === 'seeking' || p.status === 'undeclared') && !leaving.has(p.id);
  const waitingFor = (oid: string, exclude: string[] = []) => {
    const out: NearFutureItem['waiting'] = [];
    const seen = new Set(exclude);
    const add = (patientId: string, why: 'queued' | 'watching' | 'fits') => {
      if (seen.has(patientId)) return;
      seen.add(patientId);
      out.push({ patientId, why });
    };
    const eligible = patients.filter((p) => seekingLike(p) && !fixedByPatient[p.id] && isFit(matchOf(p.id, oid)));
    eligible.filter((p) => p.queue.some((e) => e.openingId === oid) && !assignment[p.id]).sort(bySeniority).forEach((p) => add(p.id, 'queued'));
    const o = openingOf(oid);
    patients
      .filter((p) => !leaving.has(p.id) && p.watches.some((w) => w.reason === 'slot' && (w.openingId === oid || (!w.openingId && w.trialId === o?.trial.id))))
      .forEach((p) => add(p.id, 'watching'));
    eligible.filter((p) => !assignment[p.id]).sort(bySeniority).forEach((p) => add(p.id, 'fits'));
    return out;
  };
  for (const { opening } of openingPairs) {
    if (opening.state === 'on_hold') {
      const slots = `${opening.slotsTotal} slot${opening.slotsTotal === 1 ? '' : 's'} when it opens`;
      nearFuture.push(
        opening.opensOn
          ? {
              id: `nf-open-${opening.id}`,
              openingId: opening.id,
              kind: 'opens_on',
              date: opening.opensOn,
              slots: opening.slotsTotal,
              title: `Opens ${fmtShort(opening.opensOn)}`,
              note: daysBetween(TODAY, opening.opensOn) <= SOON_DAYS ? `Opening soon · ${slots}` : `On hold until then · ${slots}`,
              placedElsewhere: 0,
              waiting: waitingFor(opening.id),
            }
          : {
              id: `nf-nodate-${opening.id}`,
              openingId: opening.id,
              kind: 'no_date',
              slots: opening.slotsTotal,
              title: 'On hold, no date set',
              note: slots.charAt(0).toUpperCase() + slots.slice(1),
              placedElsewhere: 0,
              waiting: waitingFor(opening.id),
            },
      );
    }
    opening.externalHolds.forEach((h, i) => {
      if (!h.mayReturnOn) return;
      nearFuture.push({
        id: `nf-ext-${opening.id}-${i}`,
        openingId: opening.id,
        kind: 'may_return',
        date: h.mayReturnOn,
        slots: 1,
        title: `1 slot may reopen ${fmtShort(h.mayReturnOn)}`,
        note: h.returnNote ?? h.label,
        placedElsewhere: 0,
        waiting: waitingFor(opening.id),
      });
    });
    fixed
      .filter((pr) => pr.openingId === opening.id && pr.status === 'accepted' && pr.holdUntil)
      .filter((pr) => !pr.steps.find((s) => s.kind === 'consent_call')?.doneAt)
      .forEach((pr) => {
        nearFuture.push({
          id: `nf-hold-${pr.id}`,
          openingId: opening.id,
          kind: 'consent',
          date: pr.holdUntil,
          slots: 1,
          title: `1 slot may reopen ${fmtShort(pr.holdUntil!)} if consent is not reached`,
          note: `Held for consent until ${fmtShort(pr.holdUntil!)}`,
          heldForPatientId: pr.patientId,
          placedElsewhere: 0,
          waiting: waitingFor(opening.id, [pr.patientId]),
        });
      });
  }
  for (const n of nearFuture) {
    n.placedElsewhere = patients.filter(
      (p) => seekingLike(p) && p.id !== n.heldForPatientId && isFit(matchOf(p.id, n.openingId)) && (!!assignment[p.id] || !!fixedByPatient[p.id]),
    ).length;
  }
  nearFuture.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));

  // free slots a patient fits (frozen snapshot: freed by a decision at the meeting)
  const freeFor = (p: Patient): string[] =>
    fixedByPatient[p.id] || assignment[p.id]
      ? []
      : possibleNowOf(p).filter((oid) => unfilledOf(oid) > 0 && !dismissedKeys.has(key(p.id, oid)));

  // blocked
  const blocked: Blocked[] = [];
  const blockedBy: Record<string, Blocked> = {};
  const names = (ids: string[], joiner: string) => ids.map((oid) => labelFor(trials, oid)).join(joiner);
  for (const p of placeable) {
    if (assignment[p.id] || freeFor(p).length) continue;
    const queueIds = p.queue.map((e) => e.openingId);
    const hintOpeningIds = possibleNowOf(p).filter((oid) => !queueIds.includes(oid));
    const fitIds = queueIds.filter((oid) => isFit(matchOf(p.id, oid)));
    let b: Blocked;
    if (fitIds.length === 0) {
      const sc = queueIds.map((oid) => matchOf(p.id, oid)).find((m) => m?.result === 'needs_status_change');
      const stage = p.clinical.stage ? `Stage ${p.clinical.stage}` : 'not staged';
      b = {
        patientId: p.id,
        reason: 'no_longer_eligible',
        label: 'No longer eligible',
        headline: `No longer eligible for ${names(queueIds, ' or ')}`,
        short: `No longer eligible for ${names(queueIds, ', ')}`,
        detail: sc
          ? `Re-matched ${fmtShort(p.matchesCheckedOn)}: ${labelFor(trials, sc.openingId)} needs ${sc.needs}; the record says ${stage}. Still queued for Optimized Match.`
          : `Not eligible for ${names(queueIds, ', ')} on the ${fmtShort(p.matchesCheckedOn)} match. Still queued for Optimized Match.`,
        openingIds: queueIds,
        hintOpeningIds,
      };
    } else {
      const live = fitIds.filter((oid) => !dismissedKeys.has(key(p.id, oid)));
      if (live.length === 0) {
        const pr = dismissedPairings.filter((x) => x.patientId === p.id).sort((a, c) => (a.decidedAt < c.decidedAt ? 1 : -1))[0];
        const why = `${dismissReasonLabel(pr.dismissReason)}${pr.dismissNote ? `: ${pr.dismissNote}` : ''}`;
        b = {
          patientId: p.id,
          reason: 'dismissed',
          label: 'Dismissed by the team',
          headline: `Dismissed for ${labelFor(trials, pr.openingId)} (${dismissReasonLabel(pr.dismissReason).toLowerCase()})`,
          short: `Dismissed: ${dismissReasonLabel(pr.dismissReason).toLowerCase()}`,
          detail: `${labelFor(trials, pr.openingId)} · ${why}. Still queued for Optimized Match.`,
          openingIds: fitIds,
          hintOpeningIds,
          pairing: pr,
        };
      } else {
        const withSlots = live.filter((oid) => openNow[oid] > 0);
        if (withSlots.length === 0) {
          const soon = nearFuture.find((n) => live.includes(n.openingId) && n.date);
          b = {
            patientId: p.id,
            reason: 'no_slot_in_opening',
            label: 'No open slot',
            headline: `No open slot in ${names(live, ' or ')}${soon ? ` (${soon.title.charAt(0).toLowerCase()}${soon.title.slice(1)})` : ''}`,
            short: `No open slot in ${names(live, ', ')}`,
            detail: `Of the slots they are queued for, they fit only ${names(live, ' or ')}, which ${live.length > 1 ? 'have' : 'has'} no open slot now.${soon ? ` ${soon.title}.` : ''}`,
            openingIds: live,
            hintOpeningIds,
          };
        } else {
          // Every slot they want is proposed to someone else. With the plan already seating as
          // many patients as it can, those are patients who entered the pool earlier (or the
          // same day): seating this one instead would only swap who waits.
          const n = withSlots.reduce((sum, oid) => sum + openNow[oid], 0);
          const ahead = proposals.filter((x) => withSlots.includes(x.openingId)).map((x) => x.patientId);
          // every slot they are in line for, not only the best one (a patient first in line for two trials names both)
          const lines: InLine[] = withSlots
            .map((oid) => ({ openingId: oid, n: nextInLineOf(oid).indexOf(p.id) + 1 }))
            .filter((x) => x.n > 0)
            .sort((a, c) => a.n - c.n || withSlots.indexOf(a.openingId) - withSlots.indexOf(c.openingId));
          const line = lines[0];
          const where = names(withSlots, ' and ');
          const inLineText = lines.map((x) => `${labelFor(trials, x.openingId)}${x.n > 1 ? ` (${ordinal(x.n)})` : ''}`).join(' and ');
          const inLineSentence = lines.map((x) => `${x.n === 1 ? 'first' : ordinal(x.n)} in line for ${labelFor(trials, x.openingId)}`).join(' and ');
          b = {
            patientId: p.id,
            reason: 'seats_taken',
            label: line ? 'Next in line' : 'Slots proposed to others',
            headline: `Every open slot in ${where} is proposed to others`,
            short: line ? `Next in line for ${inLineText}` : 'Every open slot proposed to others',
            detail:
              `${where}: ${n} open slot${n === 1 ? '' : 's'}, all proposed to others. The plan already seats as many patients as it can, and ties go to whoever entered the pool first. ` +
              (line ? `${inLineSentence.charAt(0).toUpperCase()}${inLineSentence.slice(1)} if an offer falls through.` : 'Not next in line yet.'),
            openingIds: withSlots,
            hintOpeningIds,
            aheadIds: ahead,
            inLine: line,
            inLineAll: lines,
          };
        }
      }
    }
    blocked.push(b);
    blockedBy[p.id] = b;
  }
  // On the agenda (added by hand, or listed at the snapshot) with nothing queued and nothing open that fits now.
  for (const p of patients) {
    if (!(p.addedToReviewBy || listedGroup.has(p.id)) || p.status === 'not_seeking' || leaving.has(p.id)) continue;
    if (p.queue.length || fixedByPatient[p.id] || possibleNowOf(p).length) continue;
    const b: Blocked = {
      patientId: p.id,
      reason: 'nothing_fits',
      label: 'Nothing fits now',
      headline: 'Nothing queued, and no open slot fits',
      short: 'Nothing queued, no open slot fits now',
      detail: p.addedToReviewBy
        ? 'Added to the review by hand. No open slot fits today; Near future shows what may open.'
        : 'On the agenda since the snapshot. The open slots that fit them are taken now; Near future shows what may open.',
      openingIds: [],
      hintOpeningIds: [],
    };
    blocked.push(b);
    blockedBy[p.id] = b;
  }

  // openings
  const STATUS_ORDER: CandidateStatus[] = [
    'accepted',
    'pre_screening',
    'screening',
    'proposed',
    'next_in_line',
    'proposed_elsewhere',
    'committed_elsewhere',
    'queued',
    'dismissed',
    'not_eligible',
  ];
  const openings: OpeningView[] = openingPairs.map(({ trial, opening }) => {
    const queued = patients
      .filter((p) => p.status !== 'not_seeking' && !leaving.has(p.id) && p.queue.some((e) => e.openingId === opening.id))
      .sort(bySeniority);
    const line = nextInLineOf(opening.id);
    const rows: Candidate[] = queued.map((p) => {
      const m = matchOf(p.id, opening.id)!;
      const fx = fixedByPatient[p.id];
      const asg = assignment[p.id];
      let status: CandidateStatus;
      let elsewhereOpeningId: string | undefined;
      if (fx?.openingId === opening.id) status = fx.status as HeldStatus;
      else if (asg === opening.id) status = 'proposed';
      else if (dismissedKeys.has(key(p.id, opening.id))) status = 'dismissed';
      else if (!isFit(m)) status = 'not_eligible';
      else if (fx) {
        status = 'committed_elsewhere';
        elsewhereOpeningId = fx.openingId;
      } else if (asg) {
        status = 'proposed_elsewhere';
        elsewhereOpeningId = asg;
      } else if (line.includes(p.id)) status = 'next_in_line';
      else status = 'queued';
      return {
        patientId: p.id,
        status,
        inLine: status === 'next_in_line' ? line.indexOf(p.id) + 1 : undefined,
        elsewhereOpeningId,
        match: m,
        blocked: !!blockedBy[p.id],
      };
    });
    // stable sort: within a status, pool seniority (next in line: their place in line)
    const candidates = rows
      .map((r, i) => ({ r, i }))
      .sort((a, b) => STATUS_ORDER.indexOf(a.r.status) - STATUS_ORDER.indexOf(b.r.status) || (a.r.inLine ?? 0) - (b.r.inLine ?? 0) || a.i - b.i)
      .map((x) => x.r);
    const queuedIds = new Set(queued.map((p) => p.id));
    const proposed = proposals.filter((x) => x.openingId === opening.id).map((x) => x.patientId);
    return {
      trial,
      opening,
      short: openingShort(trial, opening),
      full: openingFull(trial, opening),
      openNow: openNow[opening.id],
      fixed: fixed.filter((pr) => pr.openingId === opening.id),
      proposed,
      nextInLine: line.filter((pid) => rows.some((r) => r.patientId === pid && r.status === 'next_in_line')),
      candidates,
      fitNotQueued: patients
        .filter((p) => seekingLike(p) && !queuedIds.has(p.id) && !fixedByPatient[p.id] && isFit(matchOf(p.id, opening.id)))
        .map((p) => p.id),
      watching: patients
        .filter((p) => p.watches.some((w) => w.reason === 'slot' && (w.openingId === opening.id || (!w.openingId && w.trialId === trial.id))))
        .map((p) => p.id),
      blocks: candidates.filter((c) => (c.status === 'next_in_line' || c.status === 'queued') && c.blocked).map((c) => c.patientId),
      unfilled: unfilledOf(opening.id),
    };
  });
  const openingById = Object.fromEntries(openings.map((o) => [o.opening.id, o]));

  // decisions
  const decisions: Decision[] = [
    ...proposals.map((x) => ({
      key: `prop|${x.patientId}|${x.openingId}`,
      kind: 'proposed' as const,
      patientId: x.patientId,
      openingId: x.openingId,
    })),
    ...fixed.map((pr) => ({
      key: pr.id,
      kind: pr.status as HeldStatus,
      patientId: pr.patientId,
      openingId: pr.openingId,
      pairing: pr,
    })),
    ...dismissedPairings.map((pr) => ({
      key: pr.id,
      kind: 'dismissed' as const,
      patientId: pr.patientId,
      openingId: pr.openingId,
      pairing: pr,
    })),
  ];

  // patients
  const patientViews: PatientView[] = patients.map((p) => {
    const fx = fixedByPatient[p.id];
    const possibleNow = possibleNowOf(p);
    const possibleSoon = nearFuture.filter((n) => n.heldForPatientId !== p.id && n.waiting.some((w) => w.patientId === p.id)).map((n) => n.id);
    const decision =
      decisions.find((d) => d.patientId === p.id && d.kind !== 'proposed' && d.kind !== 'dismissed') ??
      decisions.find((d) => d.patientId === p.id && d.kind === 'proposed') ??
      decisions.filter((d) => d.patientId === p.id && d.kind === 'dismissed').sort((a, b) => ((a.pairing?.decidedAt ?? '') < (b.pairing?.decidedAt ?? '') ? 1 : -1))[0];

    // the meeting agenda: live statuses; who is listed comes from the frozen agenda too (SR16)
    let status: AgendaStatus | undefined;
    const free = freeFor(p);
    const listed = listedGroup.has(p.id);
    const dismissedHere = dismissedPairings
      .filter((pr) => pr.patientId === p.id && atThisMeeting(pr.decidedAt))
      .sort((a, b) => (a.decidedAt < b.decidedAt ? 1 : -1));
    const removing = removals.find((r) => r.patientId === p.id);
    if (removing) status = 'removing';
    else if (p.status === 'not_seeking') {
      if (removedAtFinish.has(p.id) && p.notSeekingReason === 'removed_at_meeting') status = 'removed';
      else if (listed) status = 'left';
    } else if (p.status === 'seeking' || p.addedToReviewBy || fx || listed) {
      if (fx?.status === 'accepted') status = atThisMeeting(fx.decidedAt) ? (fx.placedByHand ? 'placed_now' : 'committed_now') : 'committed';
      else if (fx) status = fx.status as 'pre_screening' | 'screening';
      else if (assignment[p.id]) status = 'proposed';
      else if (free.length) status = 'slot_free';
      else if (blockedBy[p.id]) status = dismissedHere.length ? 'dismissed' : 'blocked';
      else if (p.queue.length === 0 && possibleNow.length) status = 'not_queued';
      else if (listed) status = 'left';
    }
    const agenda: AgendaInfo | undefined = status ? { status, bucket: AGENDA_BUCKET[status], freeOpeningIds: free } : undefined;

    let boardStatus: BoardStatus;
    if (fx?.status === 'accepted') boardStatus = 'slot_accepted';
    else if (fx?.status === 'pre_screening') boardStatus = 'pre_screening';
    else if (fx?.status === 'screening') boardStatus = 'screening';
    else if (agenda && p.queue.length === 0) boardStatus = 'not_queued';
    else if (possibleNow.length > 0) boardStatus = 'seeking';
    else if (possibleSoon.length > 0) boardStatus = 'near_future';
    else boardStatus = 'no_possible';
    const openStep = fx ? fx.steps.find((s) => !s.doneAt && !s.auto) : undefined;
    return {
      patient: p,
      matches: matchLists[p.id],
      matchById: matchesBy[p.id],
      inReview: !!agenda,
      agenda,
      listedGroup: listed ? listedGroup.get(p.id) : undefined,
      removing,
      dismissedHere,
      possibleNow,
      possibleSoon,
      decision,
      blocked: blockedBy[p.id],
      boardStatus,
      fixedPairing: fx,
      openStep: fx && openStep ? { pairing: fx, step: openStep } : undefined,
      inPoolSince: inPoolSince(p),
    };
  });

  const decidedHere = pairings.filter((pr) => atThisMeeting(pr.decidedAt));
  const sinceSnapshot = {
    committed: decidedHere.filter((pr) => isHeld(pr) && !pr.placedByHand).length,
    placed: decidedHere.filter((pr) => isHeld(pr) && !!pr.placedByHand).length,
    dismissed: decidedHere.filter((pr) => pr.status === 'dismissed').length,
    removing: removals.length,
    removed: removedAtFinish.size,
  };

  // The walking order (SR16): the frozen agenda, then anyone on it since (added by hand, or newly
  // eligible) at the end of their physician's group. Without a meeting: ordered as a snapshot would.
  const onAgenda = patientViews.filter((v) => v.agenda);
  const viewById = Object.fromEntries(patientViews.map((v) => [v.patient.id, v]));
  let agendaOrder: AgendaEntry[];
  if (frozen) {
    agendaOrder = frozen.filter((e) => viewById[e.patientId]?.agenda);
    onAgenda
      .filter((v) => !listedGroup.has(v.patient.id))
      .sort((a, b) => a.patient.last.localeCompare(b.patient.last) || a.patient.first.localeCompare(b.patient.first))
      .forEach((v) => insertInGroup(agendaOrder, { patientId: v.patient.id, group: v.patient.mainPhysicianId }));
  } else {
    agendaOrder = orderAgenda(onAgenda);
  }
  const inBucket = (b: AgendaBucket) => agendaOrder.filter((e) => viewById[e.patientId].agenda!.bucket === b).length;
  const slotsOf = (items: NearFutureItem[]) => items.reduce((n, x) => n + x.slots, 0);
  return {
    openings,
    openingById,
    patients: patientViews,
    patientById: viewById,
    decisions,
    blocked: blocked.filter((b) => viewById[b.patientId]?.agenda?.bucket === 'blocked'),
    nearFuture,
    proposals,
    agendaOrder,
    counts: {
      agenda: agendaOrder.length,
      decide: inBucket('decide'),
      blocked: inBucket('blocked'),
      progress: inBucket('progress'),
      decided: inBucket('decided'),
      openNow: openings.reduce((n, o) => n + o.openNow, 0),
      openingSoon: slotsOf(nearFuture.filter(isOpeningSoon)),
      onHold: slotsOf(nearFuture.filter((n) => n.kind === 'no_date' || (n.kind === 'opens_on' && !isOpeningSoon(n)))),
      heldForConsent: nearFuture.filter((n) => n.kind === 'consent').length,
    },
    sinceSnapshot,
  };
}

/**
 * "N of M placed" for the proposal's ⓘ (SR27): how many patients the snapshot's plan gives a
 * slot, out of the open slots it planned. Slots committed or placed at this meeting count as
 * open (they were when the snapshot ran), so the numbers hold while the room decides.
 */
export function planPlaced(state: Pick<DemoState, 'snapshot' | 'meeting'>, board: Board): { placed: number; openSlots: number } {
  const since = state.meeting.snapshotAt;
  const openSlots = board.openings
    .filter((o) => o.opening.state === 'open')
    .reduce((n, o) => n + o.openNow + o.fixed.filter((pr) => pr.decidedAt >= since).length, 0);
  return { placed: state.snapshot.proposals.length, openSlots };
}

/** Run snapshot: the live plan and its next in line, to freeze for the meeting. */
export function takeSnapshot(state: Pick<DemoState, 'patients' | 'trials' | 'pairings'>, at: string, by: UserId): Snapshot {
  const live = computeBoard({ patients: state.patients, trials: state.trials, pairings: state.pairings });
  return {
    at,
    by,
    proposals: live.proposals,
    nextInLine: Object.fromEntries(live.openings.filter((o) => o.nextInLine.length).map((o) => [o.opening.id, o.nextInLine])),
  };
}

/** The agenda a new meeting walks, frozen with its snapshot (SR16): membership and order. */
export function freezeAgenda(state: Pick<DemoState, 'patients' | 'trials' | 'pairings'>, snapshot: Snapshot): AgendaEntry[] {
  return computeBoard({ patients: state.patients, trials: state.trials, pairings: state.pairings, snapshot }).agendaOrder;
}

// ── Place a patient in a slot (Commit to offer, or by hand) ─────────────

export type PlaceCheck =
  | { ok: false; reason: string }
  /** accept: Commit to offer, the snapshot's own plan (its proposal, or its next in line for a freed slot); place: by hand, an override of the plan */
  | { ok: true; kind: 'accept' | 'place' };

const HELD_WORD: Record<HeldStatus, string> = { accepted: 'Committed', pre_screening: 'Pre-screening', screening: 'Screening' };

/** Can this patient go into this opening's slot right now, and is it Commit to offer or a placement by hand? */
export function placeCheck(board: Board, patientId: string, openingId: string): PlaceCheck {
  const pv = board.patientById[patientId];
  const ov = board.openingById[openingId];
  if (!pv || !ov) return { ok: false, reason: 'Not a slot' };
  if (pv.removing) return { ok: false, reason: 'Removing at Finish: undo the removal first' };
  const fx = pv.fixedPairing;
  if (fx) {
    const what = HELD_WORD[fx.status as HeldStatus];
    return { ok: false, reason: fx.openingId === openingId ? `${what} here already` : `${what} for ${board.openingById[fx.openingId]?.short ?? 'another slot'}: undo that first` };
  }
  if (pv.patient.status === 'not_seeking') return { ok: false, reason: 'Not seeking: change the status first' };
  if (ov.opening.state !== 'open') return { ok: false, reason: 'On hold: no slot open yet' };
  const m = pv.matchById[openingId];
  if (!isFit(m)) {
    if (m?.result === 'needs_status_change') return { ok: false, reason: `Not a fit until the record shows ${m.needs}` };
    const chk = m?.checks.find((x) => x.outcome === 'not_met');
    return { ok: false, reason: chk ? `Not a fit: ${chk.patientHas}, needs ${chk.trialWants}` : 'Not a fit' };
  }
  if (ov.openNow === 0) return { ok: false, reason: 'No open slot here' };
  if (pv.decision?.kind === 'proposed' && pv.decision.openingId === openingId) return { ok: true, kind: 'accept' };
  const n = ov.nextInLine.indexOf(patientId);
  if (n >= 0 && n < ov.unfilled) return { ok: true, kind: 'accept' };
  return { ok: true, kind: 'place' };
}

export interface PlaceChange {
  patientId: string;
  /** their proposal before the placement (undefined: none) */
  from?: string;
  /** their proposal after it (undefined: none) */
  to?: string;
  /** set when they end up with no proposal */
  blockedLabel?: string;
  blockedReason?: BlockedReason;
}

type SimState = Pick<DemoState, 'patients' | 'trials' | 'pairings'> & { snapshot?: Snapshot; meeting?: Meeting };

/**
 * Plans the board as if the patient were placed in the opening by hand, and lists every other
 * patient whose proposal changes: the one who loses this slot (and, without a frozen snapshot,
 * anyone who moves up into the slot the patient was proposed for before).
 */
export function simulatePlace(state: SimState, board: Board, patientId: string, openingId: string, me: UserId, at: string): { released?: string; changes: PlaceChange[] } {
  const sim = computeBoard({
    patients: state.patients,
    trials: state.trials,
    snapshot: state.snapshot,
    meeting: state.meeting,
    pairings: [
      ...state.pairings.filter((x) => !(x.patientId === patientId && x.openingId === openingId)),
      { id: 'sim', patientId, openingId, status: 'accepted', decidedAt: at, decidedBy: me, steps: [], trail: [], placedByHand: { reason: 'other' } },
    ],
  });
  const mine = board.proposals.find((x) => x.patientId === patientId)?.openingId;
  return { released: mine && mine !== openingId ? mine : undefined, changes: proposalChanges(state.patients, board, sim, patientId) };
}

/** Every patient but one whose proposal differs between two plans, and why they have none now. */
function proposalChanges(patients: Patient[], board: Board, sim: Board, skipId: string): PlaceChange[] {
  const before = Object.fromEntries(board.proposals.map((x) => [x.patientId, x.openingId]));
  const after = Object.fromEntries(sim.proposals.map((x) => [x.patientId, x.openingId]));
  const changes: PlaceChange[] = [];
  for (const p of patients) {
    if (p.id === skipId || before[p.id] === after[p.id]) continue;
    const b = after[p.id] ? undefined : sim.patientById[p.id]?.blocked;
    changes.push({ patientId: p.id, from: before[p.id], to: after[p.id], blockedLabel: b?.label, blockedReason: b?.reason });
  }
  return changes;
}

// ── Revert a committed slot ─────────────────────────────────────────────

/** The step Undo applies to: the latest one marked done by hand. Steps complete in order, so it is the last done. */
export function lastUndoableStep(pr: Pairing): Step | undefined {
  return [...pr.steps].reverse().find((s) => s.doneAt && !s.auto && s.kind !== 'accepted');
}

/** reopen: released, they stay queued and the next snapshot may propose the same slot again; dismiss: released and kept out */
export type RevertOutcome = 'reopen' | 'dismiss';

/**
 * Plans the board as if a committed, placed, pre-screening or screening pairing were reverted:
 * where the patient lands (proposed somewhere, or blocked) and whose proposal changes now the
 * slot is free. With a frozen snapshot, a reverted patient gets back only what the snapshot
 * proposed for them.
 */
export function simulateRevert(state: SimState, board: Board, pairing: Pairing, outcome: RevertOutcome): { own: PlaceChange; changes: PlaceChange[] } {
  const { patientId, openingId } = pairing;
  const rest = state.pairings.filter((x) => x.id !== pairing.id);
  const sim = computeBoard({
    patients: state.patients,
    trials: state.trials,
    snapshot: state.snapshot,
    meeting: state.meeting,
    pairings:
      outcome === 'dismiss'
        ? [...rest, { id: 'sim', patientId, openingId, status: 'dismissed', decidedAt: pairing.decidedAt, decidedBy: pairing.decidedBy, steps: [], trail: [] }]
        : rest,
  });
  const to = sim.proposals.find((x) => x.patientId === patientId)?.openingId;
  const b = to ? undefined : sim.patientById[patientId]?.blocked;
  return {
    own: { patientId, to, blockedLabel: b?.label, blockedReason: b?.reason },
    changes: proposalChanges(state.patients, board, sim, patientId),
  };
}

export interface Alternative {
  openingId: string;
  /** patients who would lose their proposal and get no other (the price of the swap) */
  strands: string[];
  /** the slot they were proposed for, left free by the swap */
  frees?: string;
  kind: 'accept' | 'place';
}

/**
 * "Why this slot" and the other slots of a patient: every other open slot they could go into
 * now, each with who would be left without a slot if the team placed them there instead. The
 * same question as the playground's substitution impact matrix; an empty list is a free swap.
 */
export function alternativesFor(state: SimState, board: Board, patientId: string, me: UserId, at: string): Alternative[] {
  const pv = board.patientById[patientId];
  if (!pv || pv.fixedPairing) return [];
  const here = pv.decision?.kind === 'proposed' ? pv.decision.openingId : undefined;
  const candidates = [...new Set([...pv.patient.queue.map((e) => e.openingId), ...pv.possibleNow])];
  return candidates
    .filter((oid) => oid !== here)
    .flatMap((oid) => {
      const c = placeCheck(board, patientId, oid);
      if (!c.ok || state.pairings.some((x) => x.patientId === patientId && x.openingId === oid && x.status === 'dismissed')) return [];
      const sim = simulatePlace(state, board, patientId, oid, me, at);
      return [{ openingId: oid, kind: c.kind, frees: sim.released, strands: sim.changes.filter((x) => x.from && !x.to).map((x) => x.patientId) }];
    });
}
