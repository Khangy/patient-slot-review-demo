import { createContext, useContext } from 'react';
import type { Pairing, Step, UserId } from '@/domain/types';
import { daysBetween, fmtWeekday, TODAY } from '@/domain/dates';
import type { ToneName } from '@/components/ui';

// Board-wide UI state for Patient Slot Review, kept in the URL by the page.
//
// One explicit view switch (SR20): By Patient (the default), By Slot, Matrix, kept in the URL as
// `view`. By Patient walks the patient list one patient at a time (SR11, SR34): the left column is
// the list, the detail pane shows the selected patient. By Slot swaps the left column for the
// slot rail, one row per cohort (SR41), and shows one cohort in the pane. The `slot` param is read
// only in By Slot and cleared when leaving it, so nothing leaks between views.

export type BoardView = 'patient' | 'slot' | 'matrix';
export type StepsFor = 'everyone' | UserId;

export interface BoardUi {
  view: BoardView;
  setView(v: BoardView): void;
  /** the patient in the detail pane (By Patient), kept while By Slot is open */
  patientId: string | null;
  /** By Slot: the cohort (opening) in the pane */
  slotId: string | null;
  /** By Slot opened from a patient (a slot name): "Back to" returns to them */
  cameFromPatient: string | null;
  /** shows the patient in By Patient */
  selectPatient(id: string): void;
  /** By Slot on one cohort (from a patient: keeps "Back to") */
  openSlot(openingId: string): void;
  /** a row of the slot rail */
  selectSlot(openingId: string): void;
  backToPatient(): void;
  /** the walk order after the search (what ‹ › and J / K walk) */
  order: string[];
  /** the whole list in its frozen walk order: "Patient N of M" counts over it (SR16, SR44) */
  fullOrder: string[];
  step(dir: -1 | 1): void;
  /** the slot rail in walk order (SR41): "Cohort N of M" */
  slotOrder: string[];
  stepSlot(dir: -1 | 1): void;
  stepsFor: StepsFor;
  setStepsFor(s: StepsFor): void;
  query: string;
  setQuery(q: string): void;
  /** the patient's name in the board's name mode (A9) */
  nameOf(patientId: string): string;
  mrnOf(patientId: string): string;
  /** after a dialog: focus the detail pane's heading so the room (and a screen reader) lands on the result */
  focusDetail(): void;
  /** the viewer holds Run Patient Slot Review: they run the meeting (Dec 18 answer, SR46) */
  canRun: boolean;
  /** SR18: after Finish the board is read-only until the next snapshot; and always for a viewer who does not run the meeting */
  locked: boolean;
  /** why a decision button is disabled while locked */
  lockReason: string;
  /** the same, in a few words for a menu item */
  lockShort: string;
}

/** The detail pane's heading: focus lands here after a dialog. */
export const DETAIL_HEADING_ID = 'psr-detail-heading';

export const BoardUiContext = createContext<BoardUi | null>(null);

export function useBoardUi(): BoardUi {
  const ui = useContext(BoardUiContext);
  if (!ui) throw new Error('useBoardUi outside the Patient Slot Review page');
  return ui;
}

/** The step the team is on: the first one not done (automatic steps excluded). */
export function currentStep(pairing: Pairing): Step | undefined {
  return pairing.steps.find((s) => !s.doneAt && !s.auto);
}

/** Every open step of a pairing assigned to one person (current or coming). */
export function openStepsFor(pairing: Pairing, user: UserId): Step[] {
  return pairing.steps.filter((s) => !s.doneAt && !s.auto && s.assignee === user);
}

export function dueInfo(step?: Step): { text: string; tone: ToneName } | undefined {
  if (!step) return undefined;
  if (step.due) {
    const n = daysBetween(TODAY, step.due);
    if (n < 0) return { text: `overdue, was due ${fmtWeekday(step.due)}`, tone: 'red' };
    if (n === 0) return { text: 'due today', tone: 'amber' };
    return { text: `due ${fmtWeekday(step.due)}`, tone: 'grey' };
  }
  return step.dueText ? { text: step.dueText, tone: 'grey' } : undefined;
}

/** Due within the coming week (or overdue). */
export function dueThisWeek(step: Step): boolean {
  return !!step.due && daysBetween(TODAY, step.due) <= 7;
}
