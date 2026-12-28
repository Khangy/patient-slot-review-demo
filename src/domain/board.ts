import type { AgendaEntry, DemoState, HeldStatus, Meeting, Opening, Pairing, PairingSwap, Patient, PendingRemoval, PlaceReason, Snapshot, Step, Trial, UserId } from './types';
import { isFit, matchPatient, type Match } from './matching';
import { daysBetween, fmtShort, TODAY } from './dates';
import { labelFor, openingFull, openingShort, ordinal } from './names';
import { makeSolver } from './optimizer';

// Everything the Patient Slot Review board and the patient pages derive from the demo state.
// computeBoard is pure: the store memoizes it, so every change (a match, a decline, a queue, a
// re-check) flows to the patient list, the detail and the patient pages at once.
//
// Words (Dec 10, the boss's mockups, SR36): the optimizer's proposal is a Recommendation; the
// room's Provisionally Match holds the slot until Finish Meeting → Confirm Matches, which makes it
// Confirmed; Decline Recommendation is the old Dismiss; next in line is an Alternate (1st, 2nd).
// In code a recommendation is still a "proposal" and a held slot a pairing with status 'accepted'.
//
// The optimizer is the app's (optimizer.ts): the Interest List is a set, not a ranking. Every
// queued slot the patient fits counts the same, the plan matches as many patients as it can, and
// only ties go to whoever entered the pool first. It does not rank by clinical urgency. Matched,
// pre-screening and screening pairings keep their slots and take the patient out of the pool. The
// alternates for an opening are who would get a slot if one of its recommendations fell through,
// from the same re-solve the app uses for backfill.
//
// Run snapshot freezes that plan for the meeting (SR13). With a snapshot the board does not
// re-solve: it reads the snapshot's recommendations and alternates, minus what the room has
// decided since (a decline, a slot matched by hand, a patient matched elsewhere). A slot freed
// that way goes to its 1st alternate (shown as Recommended), else stays free until the next
// snapshot. A match by hand into a slot someone else holds moves that patient into the slot the
// matched patient left when they fit it (SR39); Remove Match puts everyone back.
//
// The meeting also freezes its list (SR16, SR44): who is on it and the walk order, recorded when
// the meeting opens. The groups stay live (a patient moves from Recommended to Provisionally
// matched); Patient N of M and previous / next follow the frozen order. Remove from review is a
// pending decision (SR14): until Finish the patient stays listed, and their slots are freed for
// the meeting the same way a decline frees one.
//
// Kept from the demo's design, not the app: a declined pairing is never recommended again (the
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
  /** next_in_line: the alternate rank, 1 = first to get a slot here if a recommendation falls through */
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
  /** open slots before this meeting's proposals (0 while on hold); a provisional match holds one */
  openNow: number;
  /** open slots when the snapshot ran: openNow plus the slots matched at this meeting (SR33) */
  openAtSnapshot: number;
  /** committed / pre-screening / screening pairings holding a slot here */
  fixed: Pairing[];
  proposed: string[];
  /** who would get a slot here if one of its offers fell through, first in line first */
  nextInLine: string[];
  /** proposals, then next in line, then everyone else queued, then not eligible */
  candidates: Candidate[];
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
 * What will open (SR4, SR23). Only a dated reopening within 28 days is "Reopens soon"; the rest is
 * "Paused by sponsor". Only openings that will certainly open (Dec 18 answer): a slot held for
 * consent, or held by someone in screening, is not listed as one that may come back.
 */
export interface NearFutureItem {
  id: string;
  openingId: string;
  kind: 'opens_on' | 'no_date';
  date?: string;
  slots: number;
  title: string; // "Reopens Dec 21" | "Paused by sponsor, no reopen date"
  note: string;
  /** who on the list it would serve. Patients watching a trial are not part of the meeting (Dec 18 answer, A8). */
  waiting: { patientId: string; why: 'queued' | 'fits' }[];
  /** patients who fit but already have a proposal or a held slot elsewhere */
  placedElsewhere: number;
}

export type BoardStatus = 'provisional' | 'confirmed' | 'pre_screening' | 'screening' | 'seeking' | 'near_future' | 'no_possible' | 'not_queued';

/**
 * Who the meeting walks (Nov 24 decision), with the Decided bucket of the Nov 25 round (SR17):
 * - To decide: seeking, no slot yet, with an open option: a proposal, a free slot they fit, or
 *   (nothing queued) open slots they fit.
 * - Blocked: queued, or added by hand, but the snapshot has no slot for them.
 * - In progress: pre-screening or screening (and a slot committed at an earlier meeting, still
 *   waiting for consent: in its last week of the 14-day hold the board flags it, Dec 18 answers).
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

/**
 * The patient list's groups (SR34), live: a patient moves from Recommended to Provisionally
 * matched when the room matches them. The walk order, the list and its colors use this order.
 */
export type PatientGroup =
  | 'recommended'
  | 'provisional'
  | 'confirmed'
  | 'progress'
  | 'alternate'
  /** fits an open slot but is not in the plan for it (nothing queued, or a free slot nobody ranks them for) */
  | 'other_fit'
  | 'declined'
  | 'no_slot'
  /** Remove from review, pending until Finish */
  | 'leaving'
  | 'removed'
  | 'left';

export const GROUP_ORDER: PatientGroup[] = ['recommended', 'provisional', 'confirmed', 'progress', 'alternate', 'other_fit', 'declined', 'no_slot', 'leaving', 'removed', 'left'];

/** The five stages of the stepper (SR35): Recommended, Provisional Match, Confirmed, Patient Accepted, Screen Pass / Screen Fail. */
export type Stage = 0 | 1 | 2 | 3 | 4;

export interface PatientView {
  patient: Patient;
  matches: Match[];
  matchById: Record<string, Match>;
  /** on the meeting agenda */
  inReview: boolean;
  /** undefined: not on the agenda */
  agenda?: AgendaInfo;
  /** the patient list's group, live (SR34); undefined when not on the list */
  group?: PatientGroup;
  /**
   * the stepper's stage (SR35); undefined for alternates, declined and no-slot patients. Consent
   * comes before screening, not before pre-screening (Dec 18 answer): pre-screening is still
   * Confirmed, the consent visit makes it Patient Accepted. Screen Pass / Screen Fail needs a result.
   */
  stage?: Stage;
  /** the slot the plan gives them now: the snapshot's recommendation, or 1st alternate for a slot freed at the meeting */
  rec?: { openingId: string; via: 'plan' | 'line' };
  /** every slot they are an alternate for, best rank first */
  lines: InLine[];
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
  /** the meeting's list in walk order: frozen at the snapshot, then anyone added since at the end (SR16, SR44) */
  agendaOrder: AgendaEntry[];
  counts: {
    agenda: number;
    openNow: number;
    /** patients on the list per group */
    groups: Record<PatientGroup, number>;
  };
  /** the meeting's snapshot time, and whether the meeting is open or finished */
  snapshotAt?: string;
  meetingOpen: boolean;
  meetingFinished: boolean;
  /** a match made at the open meeting: Remove Match takes it back; Finish confirms it */
  isPending(pr: Pairing): boolean;
}

/** "Reopens soon" reaches 28 days ahead (Dec 18 answer); further out (or no date) is "Paused". */
export const SOON_DAYS = 28;

/**
 * The walk order a new meeting freezes (SR44): the groups in their order at the snapshot; inside
 * Recommended the slot that expires soonest first (no deadline last); alternates by their rank;
 * then last name. Decisions never move anyone in it, so Next never skips a patient (SR16).
 */
export function orderAgenda(views: PatientView[], openings: Record<string, OpeningView>): AgendaEntry[] {
  const expiry = (v: PatientView) => (v.rec ? openings[v.rec.openingId]?.opening.expiresOn : undefined) ?? '9999-12-31';
  const rank = (v: PatientView) => v.lines[0]?.n ?? 99;
  return views
    .filter((v) => v.agenda && v.group)
    .sort(
      (a, b) =>
        GROUP_ORDER.indexOf(a.group!) - GROUP_ORDER.indexOf(b.group!) ||
        (a.group === 'recommended' ? expiry(a).localeCompare(expiry(b)) : 0) ||
        (a.group === 'alternate' ? rank(a) - rank(b) : 0) ||
        a.patient.last.localeCompare(b.patient.last) ||
        a.patient.first.localeCompare(b.patient.first),
    )
    .map((v) => ({ patientId: v.patient.id }));
}

const HELD: string[] = ['accepted', 'pre_screening', 'screening'];
export const isHeld = (pr: Pairing): boolean => HELD.includes(pr.status);

/** Why a recommendation was declined (Decline Recommendation, the old Dismiss). */
const DISMISS_LABEL: Record<string, string> = {
  patient_declined: 'Patient declined',
  screen_fail: 'Screen fail',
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
  const listed = new Set((frozen ?? []).map((e) => e.patientId));
  const meetingOpen = meeting?.status === 'open';
  const isPending = (pr: Pairing) => meetingOpen && !!snapAt && pr.decidedAt >= snapAt && pr.status !== 'dismissed';
  const removedAtFinish = new Set(meeting?.status === 'finished' ? (meeting.removals ?? []).map((r) => r.patientId) : []);
  const openingPairs = trials.flatMap((trial) => trial.openings.map((opening) => ({ trial, opening })));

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
  // still a fit (eligible or pending review). It only ever breaks ties. A patient who declined a
  // slot goes to the back of the pool once the decline is confirmed (at Finish, or a revert
  // between meetings); a screen fail, or any other reason, keeps their place (Dec 18 answer, SR47).
  const declinedOn: Record<string, string> = {};
  for (const pr of state.pairings) {
    if (pr.status !== 'dismissed' || pr.dismissReason !== 'patient_declined') continue;
    if (meetingOpen && !!snapAt && pr.decidedAt >= snapAt) continue;
    const d = pr.decidedAt.slice(0, 10);
    if (!declinedOn[pr.patientId] || d > declinedOn[pr.patientId]) declinedOn[pr.patientId] = d;
  }
  const inPoolSince = (p: Patient): string | undefined => {
    const base =
      p.queue
        .filter((e) => isFit(matchOf(p.id, e.openingId)))
        .map((e) => e.queuedOn)
        .sort()[0] ?? p.queue.map((e) => e.queuedOn).sort()[0];
    const back = declinedOn[p.id];
    return back && (!base || back > base) ? back : base;
  };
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
  // A decline keeps the pairing out of this meeting's plan only: the next run (Run snapshot) may
  // recommend the same patient for the same slot again, as the app does (Dec 18 answer, SR47).
  const blockingDismissals = dismissedPairings.filter((pr) => !!snapAt && pr.decidedAt >= snapAt);
  const dismissedKeys = new Set(blockingDismissals.map((pr) => key(pr.patientId, pr.openingId)));

  // capacity
  const openNow: Record<string, number> = {};
  for (const { opening } of openingPairs) {
    const held = opening.externalHolds.length + fixed.filter((pr) => pr.openingId === opening.id).length;
    openNow[opening.id] = opening.state === 'open' ? Math.max(0, opening.slotsTotal - held) : 0;
  }
  // Open when the snapshot ran: a slot matched at this meeting still counts, so the slot keeps
  // its alternates and the patients it went past stay Alternates, not "no open slot".
  const openAtSnap: Record<string, number> = {};
  for (const { opening } of openingPairs) {
    const matchedHere = opening.state === 'open' ? fixed.filter((pr) => pr.openingId === opening.id && atThisMeeting(pr.decidedAt)).length : 0;
    openAtSnap[opening.id] = openNow[opening.id] + matchedHere;
  }

  // The pool: seeking patients without a held slot, with every open slot they are queued for
  // and fit (in any order: the Interest List is a set).
  const wantsOf = (p: Patient) =>
    p.queue
      .map((e) => e.openingId)
      .filter((oid) => openNow[oid] > 0 && isFit(matchOf(p.id, oid)) && !dismissedKeys.has(key(p.id, oid)));
  const wantsAtSnap = (p: Patient) =>
    p.queue
      .map((e) => e.openingId)
      .filter((oid) => openAtSnap[oid] > 0 && isFit(matchOf(p.id, oid)) && !dismissedKeys.has(key(p.id, oid)));
  // the pool; a patient whose recommendation was moved by hand at the meeting (SR39) is in it even with nothing queued
  const movedIds = new Set(pairings.flatMap((pr) => (pr.swap?.moved ?? []).map((m) => m.patientId)));
  const placeable = patients
    .filter((p) => p.status === 'seeking' && !leaving.has(p.id) && (p.queue.length > 0 || movedIds.has(p.id)) && !fixedByPatient[p.id])
    .sort(bySeniority);

  const assignment: Record<string, string> = {};
  let nextInLineOf: (oid: string) => string[];

  if (snapshot) {
    // ── the meeting snapshot, frozen (SR13) ──
    // A recommendation stays while the patient is still in the pool for it (seeking, no slot
    // held, queued, a fit, not declined) and the opening still has a slot nobody else took.
    // A match by hand at this meeting may have moved a recommendation (SR39): the moved patient
    // is recommended for the slot the matched patient left, as long as they still fit it.
    const byId = Object.fromEntries(patients.map((p) => [p.id, p]));
    const moved = new Map<string, string>();
    pairings
      .filter((pr) => pr.swap?.moved.length && !!snapAt && pr.decidedAt >= snapAt)
      .sort((a, b) => (a.decidedAt < b.decidedAt ? -1 : 1))
      .forEach((pr) => pr.swap!.moved.forEach((m) => moved.set(m.patientId, m.openingId)));
    const fitsMoved = (p: Patient, oid: string) => openNow[oid] > 0 && isFit(matchOf(p.id, oid)) && !dismissedKeys.has(key(p.id, oid));
    const plan: { patientId: string; openingId: string; moved?: boolean }[] = [
      ...snapshot.proposals.filter((x) => !moved.has(x.patientId)),
      ...[...moved.entries()].map(([patientId, openingId]) => ({ patientId, openingId, moved: true })),
    ];
    const taken: Record<string, number> = {};
    for (const x of plan) {
      const p = byId[x.patientId];
      if (!p || assignment[p.id] || !placeable.includes(p)) continue;
      if (x.moved ? !fitsMoved(p, x.openingId) : !wantsOf(p).includes(x.openingId)) continue;
      if ((taken[x.openingId] ?? 0) >= openNow[x.openingId]) continue;
      taken[x.openingId] = (taken[x.openingId] ?? 0) + 1;
      assignment[p.id] = x.openingId;
    }
    // next in line, from the snapshot's backfill: still in the pool, still wanting it, no proposal
    nextInLineOf = (oid) =>
      (snapshot.nextInLine?.[oid] ?? []).filter((pid) => {
        const p = byId[pid];
        return !!p && !assignment[pid] && placeable.includes(p) && wantsAtSnap(p).includes(oid);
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
    const add = (patientId: string, why: 'queued' | 'fits') => {
      if (seen.has(patientId)) return;
      seen.add(patientId);
      out.push({ patientId, why });
    };
    const eligible = patients.filter((p) => seekingLike(p) && !fixedByPatient[p.id] && isFit(matchOf(p.id, oid)));
    eligible.filter((p) => p.queue.some((e) => e.openingId === oid) && !assignment[p.id]).sort(bySeniority).forEach((p) => add(p.id, 'queued'));
    eligible.filter((p) => !assignment[p.id]).sort(bySeniority).forEach((p) => add(p.id, 'fits'));
    return out;
  };
  for (const { opening } of openingPairs) {
    if (opening.state === 'on_hold') {
      const slots = `${opening.slotsTotal} slot${opening.slotsTotal === 1 ? '' : 's'} when it reopens`;
      nearFuture.push(
        opening.opensOn
          ? {
              id: `nf-open-${opening.id}`,
              openingId: opening.id,
              kind: 'opens_on',
              date: opening.opensOn,
              slots: opening.slotsTotal,
              title: `Reopens ${fmtShort(opening.opensOn)}`,
              note: daysBetween(TODAY, opening.opensOn) <= SOON_DAYS ? `Reopens soon · ${slots}` : `Paused until then · ${slots}`,
              placedElsewhere: 0,
              waiting: waitingFor(opening.id),
            }
          : {
              id: `nf-nodate-${opening.id}`,
              openingId: opening.id,
              kind: 'no_date',
              slots: opening.slotsTotal,
              title: 'Paused by sponsor, no reopen date',
              note: slots.charAt(0).toUpperCase() + slots.slice(1),
              placedElsewhere: 0,
              waiting: waitingFor(opening.id),
            },
      );
    }
  }
  for (const n of nearFuture) {
    n.placedElsewhere = patients.filter((p) => seekingLike(p) && isFit(matchOf(p.id, n.openingId)) && (!!assignment[p.id] || !!fixedByPatient[p.id])).length;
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
        short: `No longer fits ${names(queueIds, ', ')}`,
        detail: sc
          ? `Re-matched ${fmtShort(p.matchesCheckedOn)}: ${labelFor(trials, sc.openingId)} needs ${sc.needs}; the record says ${stage}. Still queued for Optimized Match.`
          : `Not eligible for ${names(queueIds, ', ')} on the ${fmtShort(p.matchesCheckedOn)} match. Still queued for Optimized Match.`,
        openingIds: queueIds,
      };
    } else {
      const live = fitIds.filter((oid) => !dismissedKeys.has(key(p.id, oid)));
      if (live.length === 0) {
        const pr = blockingDismissals.filter((x) => x.patientId === p.id).sort((a, c) => (a.decidedAt < c.decidedAt ? 1 : -1))[0];
        const why = `${dismissReasonLabel(pr.dismissReason)}${pr.dismissNote ? `: ${pr.dismissNote}` : ''}`;
        b = {
          patientId: p.id,
          reason: 'dismissed',
          label: 'Recommendation declined',
          headline: `Declined for ${labelFor(trials, pr.openingId)} (${dismissReasonLabel(pr.dismissReason).toLowerCase()})`,
          short: `Declined → ${labelFor(trials, pr.openingId)} · ${dismissReasonLabel(pr.dismissReason).toLowerCase()}`,
          detail: `${labelFor(trials, pr.openingId)} · ${why}. Still queued for Optimized Match.`,
          openingIds: fitIds,
            pairing: pr,
        };
      } else {
        const withSlots = live.filter((oid) => openAtSnap[oid] > 0);
        if (withSlots.length === 0) {
          const soon = nearFuture.find((n) => live.includes(n.openingId) && n.date);
          b = {
            patientId: p.id,
            reason: 'no_slot_in_opening',
            label: 'No open slot',
            headline: `No open slot in ${names(live, ' or ')}${soon ? ` (${soon.title.charAt(0).toLowerCase()}${soon.title.slice(1)})` : ''}`,
            short: `Fits ${names(live, ', ')} (no open slots)`,
            detail: `Of the slots they are queued for, they fit only ${names(live, ' or ')}, which ${live.length > 1 ? 'have' : 'has'} no open slot now.${soon ? ` ${soon.title}.` : ''}`,
            openingIds: live,
              };
        } else {
          // Every slot they want is recommended to someone else. With the plan already matching
          // as many patients as it can, those are patients who entered the pool earlier (or the
          // same day): matching this one instead would only swap who waits. An Alternate.
          const n = withSlots.reduce((sum, oid) => sum + openAtSnap[oid], 0);
          // every slot they are in line for, not only the best one (a patient first in line for two trials names both)
          const lines: InLine[] = withSlots
            .map((oid) => ({ openingId: oid, n: nextInLineOf(oid).indexOf(p.id) + 1 }))
            .filter((x) => x.n > 0)
            .sort((a, c) => a.n - c.n || withSlots.indexOf(a.openingId) - withSlots.indexOf(c.openingId));
          const line = lines[0];
          const where = names(withSlots, ' and ');
          const inLineSentence = lines.map((x) => `${ordinal(x.n)} alternate for ${labelFor(trials, x.openingId)}`).join(' and ');
          b = {
            patientId: p.id,
            reason: 'seats_taken',
            label: line ? `${ordinal(line.n)} alternate` : 'Slot given to another patient',
            headline: `Every open slot in ${where} went to another patient`,
            short: line ? `${ordinal(line.n)} alternate → ${names(lines.map((x) => x.openingId), ', ')}` : `Queued → ${names(withSlots, ', ')} · slots given to others`,
            detail:
              `${where}: ${n} open slot${n === 1 ? '' : 's'}, all recommended to others. The plan matches as many patients as it can, and ties go to whoever entered the pool first. ` +
              (line ? `${inLineSentence.charAt(0).toUpperCase()}${inLineSentence.slice(1)} if a recommendation falls through.` : 'Not an alternate this week.'),
            openingIds: withSlots,
                inLine: line,
            inLineAll: lines,
          };
        }
      }
    }
    blocked.push(b);
    blockedBy[p.id] = b;
  }
  // On the list (added by hand, or listed at the snapshot) with nothing queued and nothing open that fits now.
  for (const p of patients) {
    if (!(p.addedToReviewBy || listed.has(p.id)) || p.status === 'not_seeking' || leaving.has(p.id)) continue;
    if (p.queue.length || fixedByPatient[p.id] || possibleNowOf(p).length || assignment[p.id]) continue;
    const later = [...new Set(nearFuture.filter((n) => isFit(matchOf(p.id, n.openingId))).map((n) => n.openingId))];
    const b: Blocked = {
      patientId: p.id,
      reason: 'nothing_fits',
      label: 'No open slot fits',
      headline: 'Nothing queued, and no open slot fits',
      short: later.length ? `Fits ${names(later, ', ')} (no open slots)` : 'No open slot fits this week',
      detail: p.addedToReviewBy
        ? 'Added to the review by hand. No open slot fits this week; the slots that fit are paused or full.'
        : 'On the list since the snapshot. The open slots that fit them are taken now.',
      openingIds: later,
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
    const proposed = proposals.filter((x) => x.openingId === opening.id).map((x) => x.patientId);
    return {
      trial,
      opening,
      short: openingShort(trial, opening),
      full: openingFull(trial, opening),
      openNow: openNow[opening.id],
      openAtSnapshot: openAtSnap[opening.id],
      fixed: fixed.filter((pr) => pr.openingId === opening.id),
      proposed,
      nextInLine: line.filter((pid) => rows.some((r) => r.patientId === pid && r.status === 'next_in_line')),
      candidates,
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
    const possibleSoon = nearFuture.filter((n) => n.waiting.some((w) => w.patientId === p.id)).map((n) => n.id);
    const decision =
      decisions.find((d) => d.patientId === p.id && d.kind !== 'proposed' && d.kind !== 'dismissed') ??
      decisions.find((d) => d.patientId === p.id && d.kind === 'proposed') ??
      decisions.filter((d) => d.patientId === p.id && d.kind === 'dismissed').sort((a, b) => ((a.pairing?.decidedAt ?? '') < (b.pairing?.decidedAt ?? '') ? 1 : -1))[0];

    // the meeting agenda: live statuses; who is listed comes from the frozen agenda too (SR16)
    let status: AgendaStatus | undefined;
    const free = freeFor(p);
    const isListed = listed.has(p.id);
    const dismissedHere = dismissedPairings
      .filter((pr) => pr.patientId === p.id && atThisMeeting(pr.decidedAt))
      .sort((a, b) => (a.decidedAt < b.decidedAt ? 1 : -1));
    const removing = removals.find((r) => r.patientId === p.id);
    if (removing) status = 'removing';
    else if (p.status === 'not_seeking') {
      if (removedAtFinish.has(p.id) && p.notSeekingReason === 'removed_at_meeting') status = 'removed';
      else if (isListed) status = 'left';
    } else if (p.status === 'seeking' || p.addedToReviewBy || fx || isListed) {
      if (fx?.status === 'accepted') status = atThisMeeting(fx.decidedAt) ? (fx.placedByHand ? 'placed_now' : 'committed_now') : 'committed';
      else if (fx) status = fx.status as 'pre_screening' | 'screening';
      else if (assignment[p.id]) status = 'proposed';
      else if (free.length) status = 'slot_free';
      else if (blockedBy[p.id]) status = dismissedHere.length ? 'dismissed' : 'blocked';
      else if (p.queue.length === 0 && possibleNow.length) status = 'not_queued';
      else if (isListed) status = 'left';
    }
    const agenda: AgendaInfo | undefined = status ? { status, bucket: AGENDA_BUCKET[status], freeOpeningIds: free } : undefined;

    // alternates: every slot they want where the snapshot ranks them, best rank first
    const lines: InLine[] =
      fx || assignment[p.id]
        ? []
        : [...new Set([...wantsAtSnap(p), ...free])]
            .map((oid) => ({ openingId: oid, n: nextInLineOf(oid).indexOf(p.id) + 1 }))
            .filter((x) => x.n > 0)
            .sort((a, b) => a.n - b.n);
    // the slot the plan gives them now: the recommendation, or 1st alternate for a freed slot
    let rec: PatientView['rec'];
    if (assignment[p.id]) rec = { openingId: assignment[p.id], via: 'plan' };
    else if (status === 'slot_free') {
      const first = free.find((oid) => {
        const n = nextInLineOf(oid).indexOf(p.id);
        return n >= 0 && n < unfilledOf(oid);
      });
      if (first) rec = { openingId: first, via: 'line' };
    }
    let group: PatientGroup | undefined;
    switch (status) {
      case 'proposed':
        group = 'recommended';
        break;
      case 'slot_free':
        group = rec ? 'recommended' : lines.length ? 'alternate' : 'other_fit';
        break;
      case 'not_queued':
        group = 'other_fit';
        break;
      case 'blocked':
        group = blockedBy[p.id]?.reason === 'seats_taken' ? 'alternate' : blockedBy[p.id]?.reason === 'dismissed' ? 'declined' : 'no_slot';
        break;
      case 'committed':
        group = 'confirmed';
        break;
      case 'committed_now':
      case 'placed_now':
        group = meetingOpen ? 'provisional' : 'confirmed';
        break;
      // pre-screening is still Confirmed: consent comes before screening (Dec 18); the consent visit makes it Patient Accepted
      case 'pre_screening':
        group = 'confirmed';
        break;
      case 'screening':
        group = 'progress';
        break;
      case 'dismissed':
        group = 'declined';
        break;
      case 'removing':
        group = 'leaving';
        break;
      case 'removed':
        group = 'removed';
        break;
      case 'left':
        group = 'left';
        break;
    }
    const stage: Stage | undefined =
      group === 'recommended' ? 0 : group === 'provisional' ? 1 : group === 'confirmed' || fx?.status === 'pre_screening' ? 2 : fx?.status === 'screening' ? 3 : undefined;

    let boardStatus: BoardStatus;
    if (fx?.status === 'accepted') boardStatus = isPending(fx) ? 'provisional' : 'confirmed';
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
      group,
      stage,
      rec,
      lines,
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

  // The walk order (SR16, SR44): the frozen list, then anyone on it since (added by hand, or newly
  // eligible) at the end. Without a meeting: ordered as a snapshot would.
  const onAgenda = patientViews.filter((v) => v.agenda);
  const viewById = Object.fromEntries(patientViews.map((v) => [v.patient.id, v]));
  let agendaOrder: AgendaEntry[];
  if (frozen) {
    agendaOrder = frozen.filter((e) => viewById[e.patientId]?.agenda);
    onAgenda
      .filter((v) => !listed.has(v.patient.id))
      .sort((a, b) => a.patient.last.localeCompare(b.patient.last) || a.patient.first.localeCompare(b.patient.first))
      .forEach((v) => agendaOrder.push({ patientId: v.patient.id }));
  } else {
    agendaOrder = orderAgenda(onAgenda, openingById);
  }
  const groupCounts = Object.fromEntries(GROUP_ORDER.map((g) => [g, 0])) as Record<PatientGroup, number>;
  agendaOrder.forEach((e) => {
    const g = viewById[e.patientId]?.group;
    if (g) groupCounts[g] += 1;
  });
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
      openNow: openings.reduce((n, o) => n + o.openNow, 0),
      groups: groupCounts,
    },
    snapshotAt: snapAt,
    meetingOpen,
    meetingFinished: meeting?.status === 'finished',
    isPending,
  };
}

/**
 * The plan band's counts (SR33): patients with a recommendation or a provisional match, of the
 * patients on the list who need a slot this week (not those matched at an earlier meeting, in
 * progress); and the slots they use, of the slots open when the snapshot ran. After Finish it
 * counts what the room confirmed.
 */
export function planCounts(board: Board): { matched: number; total: number; used: number; open: number; confirmed: boolean } {
  const earlier = new Set(['committed', 'pre_screening', 'screening']);
  const views = board.agendaOrder
    .map((e) => board.patientById[e.patientId])
    .filter(Boolean)
    .filter((v) => !earlier.has(v.agenda?.status ?? ''));
  const matched = board.meetingFinished
    ? views.filter((v) => v.agenda?.status === 'committed_now' || v.agenda?.status === 'placed_now').length
    : views.filter((v) => v.group === 'recommended' || v.group === 'provisional').length;
  const open = board.openings.filter((o) => o.opening.state === 'open').reduce((n, o) => n + o.openAtSnapshot, 0);
  return { matched, total: views.length, used: Math.min(matched, open), open, confirmed: board.meetingFinished };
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

/** The list a new meeting walks, frozen with its snapshot (SR16, SR44): membership and order. */
export function freezeAgenda(state: Pick<DemoState, 'patients' | 'trials' | 'pairings'>, snapshot: Snapshot): AgendaEntry[] {
  return computeBoard({ patients: state.patients, trials: state.trials, pairings: state.pairings, snapshot }).agendaOrder;
}

// ── Match a patient to a slot (Provisionally Match, or by hand) ──────────

export type PlaceCheck =
  | { ok: false; reason: string }
  /** accept: the snapshot's own plan (their recommendation, or 1st alternate for a freed slot), one click; place: by hand, an override of the plan */
  | { ok: true; kind: 'accept' | 'place' };

const HELD_WORD: Record<HeldStatus, string> = { accepted: 'Confirmed', pre_screening: 'Pre-screening', screening: 'Patient accepted, screening' };

/**
 * Can this patient be matched to this opening's slot right now, and is it the plan's own match
 * or one by hand? While the meeting is open a provisional match stays flexible (SR39): the room
 * may move a provisionally matched patient, or match someone into a slot another patient holds
 * provisionally (that patient moves to the slot this one leaves when they fit it).
 */
export function placeCheck(board: Board, patientId: string, openingId: string): PlaceCheck {
  const pv = board.patientById[patientId];
  const ov = board.openingById[openingId];
  if (!pv || !ov) return { ok: false, reason: 'Not a slot' };
  if (pv.removing) return { ok: false, reason: 'Leaving the review at Finish: undo the removal first' };
  const fx = pv.fixedPairing;
  if (fx) {
    const pending = board.isPending(fx);
    if (fx.openingId === openingId) return { ok: false, reason: pending ? 'Provisionally matched here already' : `${HELD_WORD[fx.status as HeldStatus]} here already` };
    if (!pending) return { ok: false, reason: `${HELD_WORD[fx.status as HeldStatus]} for ${board.openingById[fx.openingId]?.short ?? 'another slot'}: revert that first` };
  }
  if (pv.patient.status === 'not_seeking') return { ok: false, reason: 'Not seeking: change the status first' };
  if (ov.opening.state !== 'open') return { ok: false, reason: 'Paused by the sponsor: no slot open' };
  const m = pv.matchById[openingId];
  if (!isFit(m)) {
    if (m?.result === 'needs_status_change') return { ok: false, reason: `Not a fit until the record shows ${m.needs}` };
    const chk = m?.checks.find((x) => x.outcome === 'not_met');
    return { ok: false, reason: chk ? `Not a fit: ${chk.patientHas}, needs ${chk.trialWants}` : 'Not a fit' };
  }
  if (ov.openNow === 0 && !ov.fixed.some((pr) => board.isPending(pr))) return { ok: false, reason: 'No open slot here' };
  if (!fx && pv.rec?.openingId === openingId) return { ok: true, kind: 'accept' };
  return { ok: true, kind: 'place' };
}

/** What a match by hand does to the slots (SR39). */
export interface MoveResult {
  /** every pairing after the move */
  pairings: Pairing[];
  /** the slot the patient leaves: their provisional match or their recommendation */
  vacated?: string;
  /** who gives up a slot in the target, and where they go (undefined: nowhere, unmatched) */
  displaced?: { patientId: string; to?: string; hadPairing: boolean };
}

type SimState = Pick<DemoState, 'patients' | 'trials' | 'pairings'> & { snapshot?: Snapshot; meeting?: Meeting };

/**
 * Matches a patient to a slot by hand, the pure part: the store builds the pairings with `make`,
 * the consequence preview builds throwaway ones. When every slot of the target is taken, the
 * patient holding one (a recommendation first, else the latest provisional match) moves to the
 * slot this patient leaves if they fit it: as a provisional match if they had one, else as a
 * recommendation. Otherwise they are unmatched. The new pairing records what to put back.
 */
export function applyMove(
  state: SimState,
  board: Board,
  patientId: string,
  openingId: string,
  make: (patientId: string, openingId: string, swappedWith?: string) => Pairing,
): MoveResult | null {
  const check = placeCheck(board, patientId, openingId);
  if (!check.ok) return null;
  const pv = board.patientById[patientId];
  const ov = board.openingById[openingId];
  const own = pv.fixedPairing && board.isPending(pv.fixedPairing) ? pv.fixedPairing : undefined;
  const vacated = own?.openingId ?? (pv.rec?.via === 'plan' ? pv.rec.openingId : undefined);
  let displaced: { patientId: string; pairing?: Pairing } | undefined;
  if (ov.unfilled === 0) {
    const recommended = ov.proposed.find((x) => x !== patientId);
    if (recommended && ov.openNow > 0) displaced = { patientId: recommended };
    else {
      const pr = ov.fixed.filter((x) => board.isPending(x) && x.patientId !== patientId).sort((a, b) => (a.decidedAt < b.decidedAt ? 1 : -1))[0];
      if (!pr) return null;
      displaced = { patientId: pr.patientId, pairing: pr };
    }
  }
  const dv = displaced ? board.patientById[displaced.patientId] : undefined;
  const declined = (pid: string, oid: string) => state.pairings.some((x) => x.patientId === pid && x.openingId === oid && x.status === 'dismissed');
  const to =
    dv && vacated && vacated !== openingId && board.openingById[vacated]?.opening.state === 'open' && isFit(dv.matchById[vacated]) && !declined(dv.patient.id, vacated)
      ? vacated
      : undefined;

  let pairings = state.pairings.filter((x) => x !== own && x !== displaced?.pairing && !(x.patientId === patientId && x.openingId === openingId));
  const mine = make(patientId, openingId);
  const swap: PairingSwap = { replaced: [own, displaced?.pairing].filter((x): x is Pairing => !!x), created: [], moved: [] };
  // The patient moved out is recommended for the slot this one left when they fit it. Never a
  // provisional match, even if they had one here: a match needs the team's approval (Dec 18, SR39).
  if (displaced && to) swap.moved.push({ patientId: displaced.patientId, openingId: to });
  if (swap.replaced.length || swap.created.length || swap.moved.length) mine.swap = swap;
  pairings.push(mine);
  return { pairings, vacated, displaced: displaced && { patientId: displaced.patientId, to, hadPairing: !!displaced.pairing } };
}

/** Where a patient sits in a plan: the slot they hold, else the slot recommended to them. */
export function slotOf(board: Board, patientId: string): string | undefined {
  const v = board.patientById[patientId];
  return v?.fixedPairing?.openingId ?? v?.rec?.openingId;
}

/** The consequence of a match by hand, for the "Other slots" sentences (SR39). */
export interface MoveConsequence {
  /** the slot the patient leaves, and who takes it (undefined: it goes unfilled) */
  vacated?: { openingId: string; takenBy?: string };
  /** every other patient on the list whose slot changes */
  changes: { patientId: string; from?: string; to?: string }[];
  before: ReturnType<typeof planCounts>;
  after: ReturnType<typeof planCounts>;
}

/** Plans the board as if the patient were matched to the opening by hand (applyMove), and diffs it. */
export function simulateMove(state: SimState, board: Board, patientId: string, openingId: string, me: UserId, at: string): MoveConsequence | null {
  const r = applyMove(state, board, patientId, openingId, (pid, oid) => ({
    id: `sim-${pid}-${oid}`,
    patientId: pid,
    openingId: oid,
    status: 'accepted',
    decidedAt: at,
    decidedBy: me,
    steps: [],
    trail: [],
    placedByHand: { reason: 'other' },
  }));
  if (!r) return null;
  const sim = computeBoard({ patients: state.patients, trials: state.trials, snapshot: state.snapshot, meeting: state.meeting, pairings: r.pairings });
  const changes = board.agendaOrder
    .map((e) => e.patientId)
    .filter((pid) => pid !== patientId && slotOf(board, pid) !== slotOf(sim, pid))
    .map((pid) => ({ patientId: pid, from: slotOf(board, pid), to: slotOf(sim, pid) }));
  return {
    vacated: r.vacated && r.vacated !== openingId ? { openingId: r.vacated, takenBy: changes.find((c) => c.to === r.vacated)?.patientId } : undefined,
    changes,
    before: planCounts(board),
    after: planCounts(sim),
  };
}

export interface PlaceChange {
  patientId: string;
  /** their proposal before (undefined: none) */
  from?: string;
  /** their proposal after (undefined: none) */
  to?: string;
  /** set when they end up with no proposal */
  blockedLabel?: string;
  blockedReason?: BlockedReason;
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

/**
 * reopen: released, they stay queued; dismiss: released and declined with a reason, out of this
 * meeting's plan. Either way the next snapshot may recommend the same slot again (Dec 18, SR47).
 */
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
        ? [...rest, { id: 'sim', patientId, openingId, status: 'dismissed', decidedAt: state.snapshot?.at ?? pairing.decidedAt, decidedBy: pairing.decidedBy, steps: [], trail: [] }]
        : rest,
  });
  const to = sim.proposals.find((x) => x.patientId === patientId)?.openingId;
  const b = to ? undefined : sim.patientById[patientId]?.blocked;
  return {
    own: { patientId, to, blockedLabel: b?.label, blockedReason: b?.reason },
    changes: proposalChanges(state.patients, board, sim, patientId),
  };
}
