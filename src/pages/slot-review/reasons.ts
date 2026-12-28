import { placeReasonLabel, slotOf, type Board, type MoveConsequence, type PatientView } from '@/domain/board';
import { isFit, keyCriterion } from '@/domain/matching';
import { fmtShort } from '@/domain/dates';
import { ordinal } from '@/domain/names';
import type { DemoState } from '@/domain/types';

// The optimizer's reasoning in plain sentences (SR37), generated from the plan, never written by
// hand. Honest about what the optimizer does: it matches as many patients as it can, and only
// ties go to whoever entered the pool first. It does not rank by clinical urgency, so no
// sentence here claims urgency the data does not have ("in the pool longest", not "progressing").

export interface ReasonCtx {
  board: Board;
  state: Pick<DemoState, 'snapshot' | 'pairings'>;
  nameOf: (patientId: string) => string;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "A", "A and B", "A, B and C" (or "or"). */
export function list(xs: string[], and = 'and'): string {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}`;
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const numberWord = (n: number) => WORDS[n] ?? String(n);

export const pronoun = (pv?: PatientView) => (pv?.patient.sex === 'M' ? 'he' : pv?.patient.sex === 'F' ? 'she' : 'they');

/** "Trial A" when the trial has one open cohort this week, else "Trial A · Cohort 1". */
export function slotWord(board: Board, openingId: string): string {
  const ov = board.openingById[openingId];
  if (!ov) return openingId;
  if (ov.opening.state !== 'open') return ov.short;
  const open = board.openings.filter((o) => o.trial.id === ov.trial.id && o.opening.state === 'open' && o.openAtSnapshot > 0);
  return open.length <= 1 ? ov.trial.short : ov.short;
}

/** Everyone on this week's list who is still in play (not leaving, not removed, not off the list). */
export function onList(board: Board): PatientView[] {
  return board.agendaOrder
    .map((e) => board.patientById[e.patientId])
    .filter((v) => !!v?.agenda && !v.removing && v.agenda.status !== 'removed' && v.agenda.status !== 'left');
}

/** Matched at an earlier meeting (Helen Ward): on the list for the hold flag, not in play for this week's open slots. */
export const matchedEarlier = (board: Board, v: PatientView): boolean =>
  !!v.fixedPairing && !!board.snapshotAt && v.fixedPairing.decidedAt < board.snapshotAt;

/** onList without the patients matched at an earlier meeting: who this week's open slots are about. */
export const inPlay = (board: Board): PatientView[] => onList(board).filter((v) => !matchedEarlier(board, v));

/** How a patient holds a slot, mid-sentence: "is provisionally matched to" Trial B. */
export function holdOf(board: Board, patientId: string): { verb: string; label: string; openingId: string; matched: boolean } | undefined {
  const v = board.patientById[patientId];
  const fx = v?.fixedPairing;
  if (fx) {
    const pending = board.isPending(fx);
    return { verb: pending ? 'is provisionally matched to' : 'is confirmed for', label: pending ? 'Provisionally matched to' : 'Confirmed for', openingId: fx.openingId, matched: true };
  }
  if (v?.rec) return { verb: 'is recommended for', label: 'Recommended for', openingId: v.rec.openingId, matched: false };
  return undefined;
}

export interface Holder {
  patientId: string;
  matched: boolean;
  pending: boolean;
  /** matched before this meeting's snapshot (Helen Ward): not one of this week's open slots */
  earlier: boolean;
}

/**
 * Who holds a slot now: matched (provisional or confirmed), recommended, or free. thisWeek leaves
 * out matches from earlier meetings, for the sentences about this week's open slots.
 */
export function holdersOf(board: Board, openingId: string, opts: { thisWeek?: boolean } = {}): Holder[] {
  const ov = board.openingById[openingId];
  if (!ov) return [];
  const snap = board.snapshotAt;
  const held = ov.fixed.map((pr) => ({ patientId: pr.patientId, matched: true, pending: board.isPending(pr), earlier: !!snap && pr.decidedAt < snap }));
  const recs = board.patients
    .filter((v) => v.rec?.openingId === openingId && !v.fixedPairing)
    .map((v) => ({ patientId: v.patient.id, matched: false, pending: false, earlier: false }));
  const all = [...held, ...recs];
  return opts.thisWeek ? all.filter((h) => !h.earlier) : all;
}

/** This week's open slots an opening has nobody for: holders from earlier meetings are not among them. */
export const freeSlots = (board: Board, openingId: string, holders: Holder[]): number =>
  Math.max(0, (board.openingById[openingId]?.openAtSnapshot ?? 0) - holders.filter((h) => !h.earlier).length);

/** The open slots a patient fits this week, other than the one they hold or are recommended for (SR39). */
export function otherSlotsFor(board: Board, patientId: string): string[] {
  const pv = board.patientById[patientId];
  if (!pv) return [];
  const own = slotOf(board, patientId);
  return board.openings
    .filter((o) => o.opening.state === 'open' && o.openAtSnapshot > 0 && o.opening.id !== own && isFit(pv.matchById[o.opening.id]))
    .map((o) => o.opening.id);
}

/** Why a slot the room freed is free again, for its 1st alternate. */
function freedBecause(ctx: ReasonCtx, openingId: string): string {
  const { board, state, nameOf } = ctx;
  const gone = state.snapshot.proposals.filter((x) => x.openingId === openingId && slotOf(board, x.patientId) !== openingId).map((x) => x.patientId);
  const why = gone.map((g) => {
    const gv = board.patientById[g];
    if (state.pairings.some((pr) => pr.patientId === g && pr.openingId === openingId && pr.status === 'dismissed')) return `${nameOf(g)}'s recommendation was declined`;
    if (gv?.removing) return `${nameOf(g)} is leaving the review`;
    const now = slotOf(board, g);
    if (now) return `${nameOf(g)} moved to ${slotWord(board, now)}`;
    return `${nameOf(g)}'s recommendation no longer applies`;
  });
  return why.length ? list(why) : 'nobody was recommended for it';
}

/** The match by hand that moved this patient's recommendation here (SR39), if one did. */
function movedBy(ctx: ReasonCtx, patientId: string, openingId: string): { patientId: string; openingId: string } | undefined {
  const pv = ctx.board.patientById[patientId];
  if (pv?.fixedPairing || pv?.rec?.openingId !== openingId) return undefined;
  const pr = ctx.state.pairings
    .filter((x) => ctx.board.isPending(x) && x.swap?.moved.some((m) => m.patientId === patientId && m.openingId === openingId))
    .sort((a, b) => (a.decidedAt < b.decidedAt ? 1 : -1))[0];
  return pr ? { patientId: pr.patientId, openingId: pr.openingId } : undefined;
}

export interface Why {
  /** "Why recommended" (or "Why matched" for a match by hand) */
  title: string;
  why: string;
  alternates: string;
}

/**
 * The reason a patient holds or is recommended for a slot, from the plan (SR37). `patient` is the
 * By Patient wording ("Marcus Bell is the only patient on this week's agenda who fits Trial C");
 * `slot` the By Slot wording ("Only patient on this week's list with KRAS G12C").
 */
export function whyRecommended(ctx: ReasonCtx, patientId: string, openingId: string, mode: 'patient' | 'slot'): Why {
  const { board, nameOf } = ctx;
  const pv = board.patientById[patientId];
  const ov = board.openingById[openingId];
  const P = nameOf(patientId);
  const S = slotWord(board, openingId);
  const he = pronoun(pv);
  const others = inPlay(board).filter((v) => v.patient.id !== patientId);
  const fitters = others.filter((v) => isFit(v.matchById[openingId]));
  const since = (v: PatientView) => v.inPoolSince ?? '9999-12-31';
  const pr = pv?.fixedPairing?.openingId === openingId ? pv.fixedPairing : undefined;
  let title = 'Why recommended';
  let why: string;
  const mentioned = new Set<string>();

  if (pr?.placedByHand) {
    title = 'Why matched';
    const note = pr.placedByHand.note;
    why = `Matched by hand (${placeReasonLabel(pr.placedByHand.reason).toLowerCase()})${note ? `: ${note.charAt(0).toLowerCase()}${note.slice(1)}` : ''}.`;
  } else if (fitters.length === 0) {
    if (mode === 'slot') why = `Only patient on this week's list with ${keyCriterion(openingId)}.`;
    else {
      why = `${P} is the only patient on this week's agenda who fits ${S} (${keyCriterion(openingId)} required).`;
      // their other slots, and who uses them
      const used = otherSlotsFor(board, patientId)
        .map((oid) => ({ oid, holder: holdersOf(board, oid, { thisWeek: true }).find((h) => h.patientId !== patientId) }))
        .filter((x): x is { oid: string; holder: Holder } => !!x.holder);
      if (used.length) {
        why += ` ${list(used.map((u) => slotWord(board, u.oid)))} ${used.length === 1 ? 'is' : 'are'} better used by ${list(used.map((u) => nameOf(u.holder.patientId)))}.`;
      }
    }
  } else if (movedBy(ctx, patientId, openingId)) {
    const by = movedBy(ctx, patientId, openingId)!;
    why = `${P} moved here from ${slotWord(board, by.openingId)} when ${nameOf(by.patientId)} was matched to ${slotWord(board, by.openingId)} by hand.`;
  } else if (pv?.rec?.via === 'line' && pv.rec.openingId === openingId) {
    const n = Math.max(1, ov.nextInLine.indexOf(patientId) + 1);
    why = `${P} was the ${ordinal(n)} alternate for ${S}, which is free again: ${freedBecause(ctx, openingId)}.`;
  } else {
    // the optimizer's contenders for this slot: queued and a fit
    const contenders = others.filter((v) => ov.candidates.some((c) => c.patientId === v.patient.id && c.status !== 'not_eligible' && c.status !== 'dismissed'));
    const elsewhere = contenders.filter((v) => {
      const h = holdOf(board, v.patient.id);
      return !!h && h.openingId !== openingId;
    });
    const waiting = contenders.filter((v) => !elsewhere.includes(v) && slotOf(board, v.patient.id) !== openingId);
    const earlierWaiting = waiting.filter((v) => since(v) < since(pv));
    const earlierElsewhere = elsewhere.filter((v) => since(v) < since(pv));
    const date = pv.inPoolSince ? fmtShort(pv.inPoolSince) : undefined;
    if (earlierWaiting.length === 0) {
      if (!earlierElsewhere.length) why = `${P} ranks first for ${S}: in the pool longest${date ? ` (since ${date})` : ''}.`;
      else {
        const e = earlierElsewhere;
        const h = holdOf(board, e[0].patient.id)!;
        const tail = e.length === 1 ? `, who ${h.verb} ${slotWord(board, h.openingId)}` : ', who are matched elsewhere';
        why = `${P} ranks first for ${S}: in the pool${date ? ` since ${date}` : ''}, longest after ${list(e.map((v) => nameOf(v.patient.id)))}${tail}.`;
        e.forEach((v) => mentioned.add(v.patient.id));
      }
    } else {
      const w = earlierWaiting.map((v) => nameOf(v.patient.id));
      why = `${P} gets ${S} because that lets the plan match the most patients. ${list(w)} ${w.length === 1 ? 'has' : 'have'} been in the pool longer but ${w.length === 1 ? 'is an alternate' : 'are alternates'} here.`;
    }
    // patients who also fit this slot and are placed in another slot this patient fits: why not swap
    const swaps = fitters
      .filter((v) => !mentioned.has(v.patient.id))
      .map((v) => ({ v, h: holdOf(board, v.patient.id) }))
      .filter((x): x is { v: PatientView; h: NonNullable<ReturnType<typeof holdOf>> } => !!x.h && x.h.openingId !== openingId && isFit(pv.matchById[x.h.openingId]));
    if (swaps.length) {
      const slots = new Set([openingId, ...swaps.map((x) => x.h.openingId)]).size;
      const filled = swaps.every((x) => x.h.matched) && !!pr ? 'filled' : 'used';
      const phrases = swaps.map((x) => `${nameOf(x.v.patient.id)} ${x.h.verb} ${slotWord(board, x.h.openingId)}`);
      why += ` ${list(phrases)}, so ${slots === 2 ? 'both slots' : `all ${numberWord(slots)} slots`} are ${filled}.`;
    }
  }

  const alts = (ov?.nextInLine ?? []).filter((x) => x !== patientId).map(nameOf);
  let alternates: string;
  if (mode === 'slot') {
    alternates = !alts.length
      ? `No alternate, so this slot stays empty if ${he} isn't matched.`
      : alts.length === 1
        ? `Alternate: ${alts[0]}, if ${he} declines.`
        : `Alternates: ${alts.slice(0, -1).join(', ')}, then ${alts[alts.length - 1]}, if ${he} declines.`;
  } else {
    alternates = !alts.length
      ? `Alternate: None this week. If ${P} declines, this slot stays open.`
      : alts.length === 1
        ? `Alternate: ${alts[0]}, if ${P} declines.`
        : `Alternates: ${alts.slice(0, -1).join(', ')}, then ${alts[alts.length - 1]}, if ${P} declines.`;
  }
  return { title, why, alternates };
}

/** Why an alternate has no slot this week (SR37). */
export function whyAlternate(ctx: ReasonCtx, patientId: string): string {
  const { board, nameOf } = ctx;
  const pv = board.patientById[patientId];
  const P = nameOf(patientId);
  const slots = [...new Set(pv.lines.map((l) => l.openingId))];
  const holders = slots
    .flatMap((oid) => holdersOf(board, oid, { thisWeek: true }))
    .filter((h, i, all) => h.patientId !== patientId && all.findIndex((x) => x.patientId === h.patientId) === i)
    .map((h) => board.patientById[h.patientId])
    .filter(Boolean);
  const date = pv.inPoolSince ? fmtShort(pv.inPoolSince) : undefined;
  const earlier = holders.filter((v) => (v.inPoolSince ?? '9999') <= (pv.inPoolSince ?? '9999'));
  const who = earlier.length
    ? `a patient in the pool longer: ${list(earlier.map((v) => `${nameOf(v.patient.id)}${v.inPoolSince ? ` (since ${fmtShort(v.inPoolSince)})` : ''}`))}`
    : 'another patient, so the plan matches the most patients';
  const ranks = pv.lines.map((l) => `${ordinal(l.n)} for ${slotWord(board, l.openingId)}`);
  const same = pv.lines.every((l) => l.n === pv.lines[0]?.n);
  const rankText = !pv.lines.length
    ? 'Not an alternate this week.'
    : same
      ? `${ordinal(pv.lines[0].n)} alternate for ${list(slots.map((oid) => slotWord(board, oid)))}.`
      : `Alternate: ${list(ranks)}.`;
  return `Every open slot ${P} is queued for and fits went to ${who}. ${P} has been in the pool${date ? ` since ${date}` : ''}. ${rankText}`;
}

// ── The consequence of a match by hand (SR39) ──────────────────────────

export interface Consequence {
  /** "Trial C goes unfilled" */
  lead?: string;
  /** "Eleanor Hughes's recommendation would move to Trial A, which she also fits" */
  moves: string[];
  /** patients left without a slot */
  unmatched: string[];
  /** "The plan stays at 3 of 6 matched." */
  plan: string;
}

export function consequenceOf(ctx: ReasonCtx, c: MoveConsequence): Consequence {
  const { board, nameOf } = ctx;
  const moves: string[] = [];
  const unmatched: string[] = [];
  for (const x of c.changes) {
    const who = nameOf(x.patientId);
    // a patient moved out is recommended for the freed slot, never matched: the team approves a match (Dec 18, SR39)
    const fx = board.patientById[x.patientId]?.fixedPairing;
    const hadMatch = !!fx && board.isPending(fx);
    if (x.from && x.to && hadMatch)
      moves.push(`${who}'s provisional match would come off, and ${pronoun(board.patientById[x.patientId])} would be recommended for ${slotWord(board, x.to)} instead, which ${pronoun(board.patientById[x.patientId])} also fits`);
    else if (x.from && x.to) moves.push(`${who}'s recommendation would move to ${slotWord(board, x.to)}, which ${pronoun(board.patientById[x.patientId])} also fits`);
    else if (x.from) unmatched.push(who);
    else if (x.to) moves.push(`${who} would take ${slotWord(board, x.to)}`);
  }
  const lead = c.vacated && !c.vacated.takenBy ? `${slotWord(board, c.vacated.openingId)} goes unfilled` : undefined;
  const a = c.after;
  const b = c.before;
  const plan =
    a.matched === b.matched ? `The plan stays at ${a.matched} of ${a.total} matched.` : a.matched < b.matched ? `Plan drops to ${a.matched} of ${a.total}.` : `Plan rises to ${a.matched} of ${a.total}.`;
  return { lead, moves, unmatched, plan };
}

/** One consequence as a sentence: "Eleanor Hughes's recommendation would move to Trial A, which she also fits. The plan stays at 3 of 5 matched." */
export function consequenceSentence(c: Consequence): string {
  const parts = [...(c.lead ? [c.lead] : []), ...c.moves, ...c.unmatched.map((u) => `${u} becomes unmatched`)];
  return parts.length ? `${cap(list(parts))}. ${c.plan}` : `No one else's slot changes. ${c.plan}`;
}

/**
 * Several "other slots" with the same kind of consequence, in one sentence, as the boss wrote it:
 * "If you do either: Trial C goes unfilled and the patient moved out (Priya Nair or Eleanor
 * Hughes) becomes unmatched. Plan drops to 2 of 6." Undefined when they differ.
 */
export function combinedSentence(cs: Consequence[]): string | undefined {
  if (cs.length < 2) return undefined;
  const first = cs[0];
  const alike = cs.every((c) => c.lead === first.lead && c.plan === first.plan && !c.moves.length && c.unmatched.length === 1);
  if (!alike) return undefined;
  const lead = first.lead ? `${first.lead} and ` : '';
  return `If you do ${cs.length === 2 ? 'either' : 'any of these'}: ${lead}the patient moved out (${list(cs.map((c) => c.unmatched[0]), 'or')}) becomes unmatched. ${first.plan}`;
}
