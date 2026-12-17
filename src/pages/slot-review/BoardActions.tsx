import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DismissReason, Pairing, PlaceReason, Step, UserId } from '@/domain/types';
import { placeCheck, simulateMove, simulateRevert, type RevertOutcome } from '@/domain/board';
import { fmtWeekday } from '@/domain/dates';
import { labelFor, member } from '@/domain/names';
import { defaultPlan, useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { useBoardUi } from './boardUi';
import { DismissDialog, HandOffDialog, PlaceDialog, RemoveFromReviewDialog, RevertDialog } from './dialogs';
import { consequenceOf, consequenceSentence, slotWord } from './reasons';

// The board's decisions, opened from anywhere on it: the patient detail, By Slot, a matrix cell.
// Provisionally Match is one click with the default steps (SR40); a match by hand, which moves
// other patients, asks first and says what moves (SR39). Every decision has Undo on its toast
// while the meeting is open. After Finish the decisions are refused with the reason (SR18);
// Revert and the follow-up steps keep working.

export type Target = { patientId: string; openingId: string };

interface BoardActionsApi {
  /** Provisionally Match: the plan's own match, one click. */
  match(t: Target): void;
  /** Decline Recommendation (asks why). */
  decline(t: Target): void;
  handOff(pairing: Pairing, step: Step): void;
  /** After Confirm Matches: release the slot, keep them queued or decline (SR10). */
  revert(pairing: Pairing): void;
  /** While the meeting is open: Remove Match, or undo a decline; nothing has gone out yet. */
  undo(pairing: Pairing): void;
  /** "Provisionally Match {name}" on any slot: one click when it is the plan's own, else the match-by-hand dialog, or why not. */
  tryPlace(patientId: string, openingId: string): void;
  /** SR14: confirm (with a main physician when there is none), then pending until Finish. */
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
  const [placing, setPlacing] = useState<Target | null>(null);
  const [declining, setDeclining] = useState<Target | null>(null);
  const [handing, setHanding] = useState<{ pairing: Pairing; step: Step } | null>(null);
  const [reverting, setReverting] = useState<Pairing | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const undoLatest = (patientId: string, openingId: string, status: Pairing['status']) => () => {
    const pr = latest.current.state.pairings.find((x) => x.patientId === patientId && x.openingId === openingId && x.status === status);
    if (pr) actions.undoPairing(pr.id);
  };
  const where = (oid: string) => labelFor(latest.current.state.trials, oid);
  /** SR18: read-only after Finish. True when the decision may go ahead. */
  const open = () => {
    if (!latest.current.ui.locked) return true;
    toast(latest.current.ui.lockReason);
    return false;
  };

  const api = useMemo<BoardActionsApi>(() => {
    const match = (t: Target) => {
      if (!open()) return;
      const plan = defaultPlan();
      actions.commit(t.patientId, t.openingId);
      toast(`Provisionally matched ${latest.current.ui.nameOf(t.patientId)} → ${where(t.openingId)}. Consent call: ${member(plan.consentBy).short}, due ${fmtWeekday(plan.consentDue)}.`, {
        actionLabel: 'Undo',
        onAction: undoLatest(t.patientId, t.openingId, 'accepted'),
      });
      latest.current.ui.focusDetail();
    };
    return {
      match,
      decline: (t) => open() && setDeclining(t),
      handOff: (pairing, step) => setHanding({ pairing, step }),
      revert: setReverting,
      undo: (pr) => {
        if (!open()) return;
        actions.undoPairing(pr.id);
        const what = pr.status === 'dismissed' ? 'Decline undone' : 'Match removed';
        const back = pr.swap ? '; everyone it moved is back' : '';
        toast(`${what}: ${latest.current.ui.nameOf(pr.patientId)} → ${where(pr.openingId)}${back}.`);
        latest.current.ui.focusDetail();
      },
      tryPlace: (patientId, openingId) => {
        if (!open()) return;
        const c = placeCheck(latest.current.board, patientId, openingId);
        if (!c.ok) toast(`${latest.current.ui.nameOf(patientId)} → ${latest.current.board.openingById[openingId]?.short ?? 'this slot'}: ${c.reason}.`);
        else if (c.kind === 'accept') match({ patientId, openingId });
        else setPlacing({ patientId, openingId });
      },
      remove: (pid) => open() && setRemoving(pid),
      undoRemove: (pid) => {
        if (!open()) return;
        actions.undoRemoval(pid);
        toast(`${latest.current.ui.nameOf(pid)} stays on the review.`);
        latest.current.ui.focusDetail();
      },
    };
  }, [toast, actions]);

  const confirmPlace = (reason: PlaceReason, note: string) => {
    if (!placing) return;
    const t = placing;
    const sim = simulateMove(state, board, t.patientId, t.openingId, me.id, now());
    actions.place(t.patientId, t.openingId, reason, note);
    setPlacing(null);
    const what = sim ? ` ${consequenceSentence(consequenceOf({ board, state, nameOf: ui.nameOf }, sim))}` : '';
    toast(`Provisionally matched ${ui.nameOf(t.patientId)} → ${where(t.openingId)} by hand.${what}`, {
      actionLabel: 'Undo',
      onAction: undoLatest(t.patientId, t.openingId, 'accepted'),
    });
    ui.focusDetail();
  };

  const confirmDecline = (reason: DismissReason, note: string) => {
    if (!declining) return;
    const t = declining;
    // The snapshot is frozen: nobody moves up on their own. Say who the slot's alternate is.
    const ov = board.openingById[t.openingId];
    const wasRecommended = board.patientById[t.patientId]?.rec?.openingId === t.openingId;
    const next = ov?.nextInLine.find((pid) => pid !== t.patientId);
    actions.dismiss(t.patientId, t.openingId, reason, note);
    setDeclining(null);
    const slot = slotWord(board, t.openingId);
    toast(
      !wasRecommended
        ? `Declined: ${ui.nameOf(t.patientId)} → ${slot}.`
        : next
          ? `Recommendation declined. ${slot} goes to its 1st alternate, ${ui.nameOf(next)}, as a recommendation.`
          : `Recommendation declined. ${slot} stays open: no alternate this week.`,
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
      ? `${ui.nameOf(pr.patientId)} is recommended for ${where(sim.own.to)}${sim.own.to === pr.openingId ? ' again' : ''}.`
      : `${slot} is free until its alternate is matched or the next snapshot.`;
    toast(`Reverted. ${taker ? `${ui.nameOf(taker.patientId)} is recommended for ${slot} now.` : own}`, {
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

  // SR14: the patient stays listed ("Leaving the review at Finish"), so the pane stays on them.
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
      {placing ? <PlaceDialog key={`p-${placing.patientId}-${placing.openingId}`} target={placing} onClose={() => setPlacing(null)} onConfirm={confirmPlace} /> : null}
      {declining ? <DismissDialog key={`d-${declining.patientId}-${declining.openingId}`} target={declining} onClose={() => setDeclining(null)} onConfirm={confirmDecline} /> : null}
      {handing ? <HandOffDialog key={`h-${handing.step.id}`} target={handing} onClose={() => setHanding(null)} onConfirm={confirmHandOff} /> : null}
      {reverting ? <RevertDialog key={`r-${reverting.id}`} pairing={reverting} onClose={() => setReverting(null)} onConfirm={confirmRevert} /> : null}
      {removing ? <RemoveFromReviewDialog key={`x-${removing}`} patientId={removing} onClose={() => setRemoving(null)} onConfirm={confirmRemove} /> : null}
    </BoardActionsContext.Provider>
  );
}
