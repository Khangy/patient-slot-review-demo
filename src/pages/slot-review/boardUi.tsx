import { createContext, useContext } from 'react';
import type { Pairing, Step, UserId } from '@/domain/types';
import { daysBetween, fmtWeekday, TODAY } from '@/domain/dates';
import type { ToneName } from '@/components/ui';

// Board-wide UI state for Patient Slot Review, kept in the URL by the page.
//
// One explicit view switch (SR20): By patient (the default), By trial, Matrix, kept in the URL as
// `view`. By patient walks the agenda one patient at a time (SR11): the left column is the
// agenda, the detail pane shows the selected patient. By trial swaps the left column for the trial
// rail (SR19) and shows one trial in the pane. The `trial` and `opening` params are read only in
// By trial and cleared when leaving it, so nothing leaks between views.

export type BoardView = 'patient' | 'trial' | 'matrix';
export type AgendaFilter = 'all' | 'decide' | 'blocked' | 'progress' | 'decided';
export type StepsFor = 'everyone' | UserId;

export interface BoardUi {
  view: BoardView;
  /** switches the view; never changes the agenda's filter */
  setView(v: BoardView): void;
  /** the patient in the detail pane (By patient), kept while By trial is open */
  patientId: string | null;
  /** By trial: the trial in the pane */
  trialId: string | null;
  /** By trial: the slot to bring into view */
  openingId: string | null;
  /** By trial opened from a patient (a slot name): "Back to" returns to them */
  cameFromPatient: string | null;
  /** shows the patient in By patient */
  selectPatient(id: string): void;
  /** By trial, for one trial, optionally scrolled to one of its slots (from a patient: keeps "Back to") */
  openTrial(trialId: string, openingId?: string | null): void;
  /** a row of the trial rail */
  selectTrial(trialId: string): void;
  backToPatient(): void;
  /** the agenda in walking order after filter and search (what the list shows) */
  order: string[];
  /** the whole agenda in its frozen order: "Patient N of M" counts over it (SR16) */
  fullOrder: string[];
  /** previous / next patient in the shown order */
  step(dir: -1 | 1): void;
  /** the trial rail in walking order (SR19) */
  trialOrder: string[];
  stepTrial(dir: -1 | 1): void;
  filter: AgendaFilter;
  setFilter(f: AgendaFilter): void;
  stepsFor: StepsFor;
  setStepsFor(s: StepsFor): void;
  query: string;
  setQuery(q: string): void;
  trialQuery: string;
  setTrialQuery(q: string): void;
  /** the patient's name in the board's name mode (A9) */
  nameOf(patientId: string): string;
  /** a short form for chips ("Nair"; "Priya N." in meeting form; masked when the name is masked) */
  shortOf(patientId: string): string;
  mrnOf(patientId: string): string;
  /** after a dialog: focus the detail pane's heading so the room (and a screen reader) lands on the result */
  focusDetail(): void;
  /** SR18: after Finish meeting the board is read-only until the next snapshot */
  locked: boolean;
  /** why a decision button is disabled while locked */
  lockReason: string;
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
