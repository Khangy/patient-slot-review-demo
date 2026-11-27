import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DismissReason, Pairing, PlaceReason, Step, UserId } from '@/domain/types';
import { placeCheck, simulatePlace, simulateRevert, type RevertOutcome } from '@/domain/board';
import { fmtWeekday } from '@/domain/dates';
import { labelFor, member } from '@/domain/names';
import { useStore, type CommitPlan } from '@/state/store';
import { useToast } from '@/components/Toast';
import { useBoardUi } from './boardUi';
import { CommitDialog, DismissDialog, HandOffDialog, PlaceDialog, placeChangeLines, RemoveFromReviewDialog, RevertDialog } from './dialogs';

// The board's decisions, opened from anywhere on it: the patient detail, the trial view, a
// matrix cell. One set of dialogs, one set of toasts with Undo. After each dialog, focus goes to
// the detail pane's heading, where the result shows. After Finish meeting the decisions are
// refused with the reason (SR18); Revert and the follow-up steps keep working.

export type Target = { patientId: string; openingId: string };

interface BoardActionsApi {
  commit(t: Target): void;
  dismiss(t: Target): void;
  handOff(pairing: Pairing, step: Step): void;
  /** After the meeting: release the slot, keep them queued or dismiss (SR10). */
  revert(pairing: Pairing): void;
  /** While the meeting is open: take a decision back, nothing has gone out yet. */
  undo(pairing: Pairing): void;
  /** "Place here": Commit to offer when the snapshot planned it, Place by hand otherwise, or say why not. */
  tryPlace(patientId: string, openingId: string): void;
  /** SR14: confirm (with a main physician when there is none), then pending until Finish meeting. */
  remove(patientId: string): void;
  undoRemove(patientId: string): void;
}

const BoardActionsContext = createContext<BoardActionsApi | null>(null);

export function useBoardActions(): BoardActionsApi {
  const api = useContext(BoardActionsContext);
  if (!api) throw new Error('useBoardActions outside the Patient Slot Review page');
  return api;
}

export function BoardActionsProvider({ children }: { children: ReactNode }) {
  const { state, board, actions, me, now } = useStore();
  const ui = useBoardUi();
  const toast = useToast();
  const latest = useRef({ state, board, ui });
  latest.current = { state, board, ui };
  const [committing, setCommitting] = useState<Target | null>(null);
  const [placing, setPlacing] = useState<Target | null>(null);
  const [dismissing, setDismissing] = useState<Target | null>(null);
  const [handing, setHanding] = useState<{ pairing: Pairing; step: Step } | null>(null);
  const [reverting, setReverting] = useState<Pairing | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const undoLatest = (patientId: string, openingId: string, status: Pairing['status']) => () => {
    const pr = latest.current.state.pairings.find((x) => x.patientId === patientId && x.openingId === openingId && x.status === status);
    if (pr) actions.undoPairing(pr.id);
  };
  const where = (oid: string) => labelFor(latest.current.state.trials, oid);
  /** SR18: read-only after Finish meeting. True when the decision may go ahead. */
  const open = () => {
    if (!latest.current.ui.locked) return true;
    toast(latest.current.ui.lockReason);
    return false;
  };

  const api = useMemo<BoardActionsApi>(
    () => ({
      commit: (t) => open() && setCommitting(t),
      dismiss: (t) => open() && setDismissing(t),
      handOff: (pairing, step) => setHanding({ pairing, step }),
      revert: setReverting,
      undo: (pr) => {
        if (!open()) return;
        actions.undoPairing(pr.id);
        const what = pr.status === 'dismissed' ? 'Dismissal' : pr.placedByHand ? 'Placement by hand' : 'Commit to offer';
        toast(`${what} undone: ${latest.current.ui.nameOf(pr.patientId)} → ${where(pr.openingId)}.`);
        latest.current.ui.focusDetail();
      },
      tryPlace: (patientId, openingId) => {
        if (!open()) return;
        const c = placeCheck(latest.current.board, patientId, openingId);
        if (!c.ok) toast(`${latest.current.ui.nameOf(patientId)} → ${latest.current.board.openingById[openingId]?.short ?? 'this slot'}: ${c.reason}.`);
        else if (c.kind === 'accept') setCommitting({ patientId, openingId });
        else setPlacing({ patientId, openingId });
      },
      remove: (pid) => open() && setRemoving(pid),
      undoRemove: (pid) => {
        if (!open()) return;
        actions.undoRemoval(pid);
        toast(`${latest.current.ui.nameOf(pid)} stays on the review.`);
        latest.current.ui.focusDetail();
      },
    }),
    [toast, actions],
  );

  const confirmCommit = (plan: CommitPlan) => {
    if (!committing) return;
    const t = committing;
    actions.commit(t.patientId, t.openingId, plan);
    setCommitting(null);
    toast(`Committed to offer. Consent call: ${member(plan.consentBy).short}, due ${fmtWeekday(plan.consentDue)}.`, {
      actionLabel: 'Undo',
      onAction: undoLatest(t.patientId, t.openingId, 'accepted'),
    });
    ui.focusDetail();
  };

  const confirmPlace = (plan: CommitPlan, reason: PlaceReason, note: string) => {
    if (!placing) return;
    const t = placing;
    const sim = simulatePlace(state, board, t.patientId, t.openingId, me.id, now());
    const lines = placeChangeLines({ changes: sim.changes }, t.patientId, ui.nameOf, where);
    actions.place(t.patientId, t.openingId, plan, reason, note);
    setPlacing(null);
    toast(`Placed by hand. ${lines[0] ?? `Consent call: ${member(plan.consentBy).short}, due ${fmtWeekday(plan.consentDue)}.`}`, {
      actionLabel: 'Undo',
      onAction: undoLatest(t.patientId, t.openingId, 'accepted'),
    });
    ui.focusDetail();
  };

  const confirmDismiss = (reason: DismissReason, note: string) => {
    if (!dismissing) return;
    const t = dismissing;
    // The snapshot is frozen: nobody moves up on their own. Say who is next in line for the freed slot.
    const wasProposed = board.openingById[t.openingId]?.proposed.includes(t.patientId);
    const next = board.openingById[t.openingId]?.nextInLine.find((pid) => pid !== t.patientId);
    actions.dismiss(t.patientId, t.openingId, reason, note);
    setDismissing(null);
    const slot = where(t.openingId);
    toast(
      !wasProposed ? `Dismissed: ${slot}.` : next ? `Dismissed. ${slot} is free: ${ui.nameOf(next)} is next in line.` : `Dismissed. ${slot} is free; nobody is next in line.`,
      { actionLabel: 'Undo', onAction: undoLatest(t.patientId, t.openingId, 'dismissed') },
    );
    ui.focusDetail();
  };

  const confirmRevert = (outcome: RevertOutcome, reason: DismissReason | null, note: string) => {
    if (!reverting) return;
    const pr = reverting;
    const sim = simulateRevert(state, board, pr, outcome);
    actions.revertPairing(pr.id, outcome, reason ?? undefined, note);
    setReverting(null);
    const slot = where(pr.openingId);
    const taker = sim.changes.find((c) => c.to === pr.openingId);
    const own = sim.own.to
      ? `${ui.nameOf(pr.patientId)} is proposed for ${where(sim.own.to)}${sim.own.to === pr.openingId ? ' again' : ''}.`
      : `${slot} is free until the next in line is committed or the next snapshot.`;
    toast(`Reverted. ${taker ? `${ui.nameOf(taker.patientId)} is proposed for ${slot} now.` : own}`, {
      actionLabel: 'Undo',
      onAction: () => actions.restorePairing(pr),
    });
    ui.focusDetail();
  };

  const confirmHandOff = (to: UserId, due: string, note: string) => {
    if (!handing) return;
    actions.handOff(handing.pairing.id, handing.step.id, to, note, due);
    toast(`${handing.step.label} handed to ${member(to).short}, due ${fmtWeekday(due)}.`);
    setHanding(null);
    ui.focusDetail();
  };

  // SR14: the patient stays listed ("Removing at Finish"), so the pane stays on them: no advance.
  const confirmRemove = (physicianId: UserId | null) => {
    if (!removing) return;
    const pid = removing;
    actions.removeFromReview(pid, physicianId ?? undefined);
    setRemoving(null);
    toast(`${ui.nameOf(pid)} leaves the review when the meeting finishes: Not seeking, removed at the meeting.`, {
      actionLabel: 'Undo',
      onAction: () => actions.undoRemoval(pid),
    });
    ui.focusDetail();
  };

  return (
    <BoardActionsContext.Provider value={api}>
      {children}
      {committing ? <CommitDialog key={`c-${committing.patientId}-${committing.openingId}`} target={committing} onClose={() => setCommitting(null)} onConfirm={confirmCommit} /> : null}
      {placing ? <PlaceDialog key={`p-${placing.patientId}-${placing.openingId}`} target={placing} onClose={() => setPlacing(null)} onConfirm={confirmPlace} /> : null}
      {dismissing ? (
        <DismissDialog key={`d-${dismissing.patientId}-${dismissing.openingId}`} target={dismissing} onClose={() => setDismissing(null)} onConfirm={confirmDismiss} />
      ) : null}
      {handing ? <HandOffDialog key={`h-${handing.step.id}`} target={handing} onClose={() => setHanding(null)} onConfirm={confirmHandOff} /> : null}
      {reverting ? <RevertDialog key={`r-${reverting.id}`} pairing={reverting} onClose={() => setReverting(null)} onConfirm={confirmRevert} /> : null}
      {removing ? <RemoveFromReviewDialog key={`x-${removing}`} patientId={removing} onClose={() => setRemoving(null)} onConfirm={confirmRemove} /> : null}
    </BoardActionsContext.Provider>
  );
}
