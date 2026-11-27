import { Box, Button, Collapse, TextField, Tooltip, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useState } from 'react';
import type { HeldStatus } from '@/domain/types';
import { lastUndoableStep, placeReasonLabel, type PatientView } from '@/domain/board';
import { fmtTime, fmtWeekday, fmtWhen } from '@/domain/dates';
import { member } from '@/domain/names';
import { isPendingDecision, useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { PersonTag, ToneChip, useTone, type ToneName } from '@/components/ui';
import { DesignNote } from '@/notes/DesignNote';
import { currentStep, useBoardUi } from './boardUi';
import { useBoardActions } from './BoardActions';
import { StepDot } from './dialogs';
import { Block, CardLabel, DueText, Muted, OpeningLink, Row } from './parts';
import { MatchChips } from './chips';

// A patient in progress: the slot they hold, its steps (owner, due date, consent hold) and its
// history. While the meeting is open a decision made at it can be undone; once Finish meeting
// commits it, Revert… is the way back (SR10). Its steps stay visible but closed until the meeting
// finishes (SR18): a consent call cannot be marked done while its commit can still be undone.

const STEPS_WAIT = 'Opens when the meeting is finished';

const TITLE: Record<HeldStatus, string> = { accepted: 'Committed', pre_screening: 'Pre-screening', screening: 'Screening' };
const TONE: Record<HeldStatus, ToneName> = { accepted: 'green', pre_screening: 'purple', screening: 'indigo' };

export function HeldSlotCard({ pv }: { pv: PatientView }) {
  const { state, actions, me } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const toast = useToast();
  const highlight = useTone('teal');
  const pr = pv.fixedPairing!;
  const status = pr.status as HeldStatus;
  const step = currentStep(pr);
  const undoable = lastUndoableStep(pr);
  const pending = isPendingDecision(state, pr);
  const consentPending = pr.status === 'accepted' && pr.holdUntil && !pr.steps.find((s) => s.kind === 'consent_call')?.doneAt;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  const historyId = `history-${pr.id}`;

  // one line: "Committed at 8:20 AM by Dr. Patel · final at Finish meeting · slot held until Thu Nov 19 for consent"
  const reason = pr.placedByHand ? `: ${placeReasonLabel(pr.placedByHand.reason)}${pr.placedByHand.note ? `, ${pr.placedByHand.note}` : ''}` : '';
  const verb = pr.placedByHand ? 'Placed by hand' : pending ? 'Committed' : 'Committed to offer';
  const decided = `${verb} ${pending ? `at ${fmtTime(pr.decidedAt)}` : fmtWhen(pr.decidedAt)} by ${member(pr.decidedBy).short}${reason}${pending ? ' · final at Finish meeting' : ''}`;
  return (
    <Box>
      <Block tone={TONE[status]}>
        <Row sx={{ gap: 1, alignItems: 'center' }}>
          <CardLabel tone={TONE[status]}>{TITLE[status]}</CardLabel>
          <Box component="span" aria-hidden="true" sx={{ color: 'text.secondary' }}>
            ·
          </Box>
          <OpeningLink openingId={pr.openingId} full size={19} />
          <DesignNote id="SR3" />
          <Box sx={{ flex: 1 }} />
          {pr.placedByHand ? <ToneChip tone="indigo" variant="outline" label="Placed by hand" /> : null}
        </Row>
        <MatchChips match={pv.matchById[pr.openingId]} size="sm" more={false} />

        {/* one line with the way back: Undo while the meeting is open, Revert after it (SR10) */}
        <Row sx={{ gap: 1 }}>
          <Box component="span" sx={{ fontSize: 15, flex: 1, minWidth: 220 }}>
            {decided}
            {consentPending ? ` · slot held until ${fmtWeekday(pr.holdUntil!)} for consent` : ''}
          </Box>
          {pending ? (
            <Button variant="outlined" onClick={() => act.undo(pr)} aria-label={`Undo: ${ui.nameOf(pr.patientId)} is not committed`}>
              Undo
            </Button>
          ) : (
            <>
              <Button variant="outlined" color="inherit" onClick={() => act.revert(pr)}>
                Revert…
              </Button>
              <DesignNote id="SR10" />
            </>
          )}
        </Row>

        <Typography component="h4" sx={{ fontSize: 14, fontWeight: 700, mt: 0.5, display: 'flex', alignItems: 'center', gap: 1 }}>
          Steps
          {pending ? (
            <Box component="span" sx={{ fontSize: 13.5, fontWeight: 500, color: 'text.secondary' }}>
              {STEPS_WAIT}
            </Box>
          ) : null}
          {pending ? <DesignNote id="SR18" /> : null}
        </Typography>
        <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
          {pr.steps.map((s, i) => {
            const done = !!s.doneAt;
            const current = s.id === step?.id;
            const mine = ui.stepsFor !== 'everyone' && s.assignee === ui.stepsFor && !done;
            return (
              <Box
                component="li"
                key={s.id}
                sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 0.75, py: 0.5, borderRadius: 1, bgcolor: mine ? highlight.bg : 'transparent' }}
              >
                <StepDot n={done ? '✓' : String(i + 1)} done={done} current={current} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Box sx={{ fontSize: 14.5, fontWeight: current ? 700 : 500 }}>{s.label}</Box>
                  <Row>
                    {s.assignee ? <PersonTag userId={s.assignee} size={20} /> : s.auto ? null : <Muted size={13.5}>unassigned</Muted>}
                    {done ? (
                      <Muted size={13.5}>
                        done {fmtWhen(s.doneAt!)}
                        {s.doneBy && s.doneBy !== s.assignee ? ` by ${member(s.doneBy).short}` : ''}
                      </Muted>
                    ) : (
                      <DueText step={s} />
                    )}
                    {s.id === undoable?.id ? (
                      <Button
                        size="small"
                        color="inherit"
                        onClick={() => {
                          actions.undoStep(pr.id, s.id);
                          toast(`${s.label}: marked not done.`);
                        }}
                        aria-label={`Undo ${s.label.toLowerCase()}`}
                        sx={{ px: 0.75, py: 0, minWidth: 0 }}
                      >
                        Undo
                      </Button>
                    ) : null}
                  </Row>
                </Box>
              </Box>
            );
          })}
        </Box>
        {step ? (
          <Row sx={{ gap: 1 }}>
            <Tooltip title={pending ? STEPS_WAIT : ''}>
              <Box component="span" sx={{ display: 'inline-flex', gap: 1, flexWrap: 'wrap' }}>
                <Button
                  variant={step.assignee === me.id ? 'contained' : 'outlined'}
                  disabled={pending}
                  onClick={() => {
                    actions.completeStep(pr.id, step.id);
                    toast(`${step.label}: marked done.`, { actionLabel: 'Undo', onAction: () => actions.undoStep(pr.id, step.id) });
                  }}
                >
                  Mark {step.label.toLowerCase()} done
                </Button>
                <Button variant="outlined" color="inherit" disabled={pending} onClick={() => act.handOff(pr, step)}>
                  Hand off…
                </Button>
              </Box>
            </Tooltip>
            <Button color="inherit" onClick={() => setNoteOpen((x) => !x)} aria-expanded={noteOpen}>
              Add note
            </Button>
          </Row>
        ) : (
          <Muted>All steps done.</Muted>
        )}
        {noteOpen ? (
          <Row sx={{ alignItems: 'flex-start' }}>
            <TextField
              size="small"
              multiline
              minRows={1}
              placeholder="e.g. left a voicemail, calling back tomorrow 10 AM"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              sx={{ flex: 1, minWidth: 220 }}
              slotProps={{ htmlInput: { 'aria-label': 'Note on this slot' } }}
            />
            <Button
              variant="contained"
              disabled={!note.trim()}
              onClick={() => {
                actions.addPairingNote(pr.id, note);
                setNote('');
                setNoteOpen(false);
                toast('Note added to the history.');
              }}
            >
              Save note
            </Button>
          </Row>
        ) : null}

        <Box>
          <Button
            size="small"
            onClick={() => setHistoryOpen((x) => !x)}
            aria-expanded={historyOpen}
            aria-controls={historyId}
            endIcon={<ExpandMoreIcon sx={{ transform: historyOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />}
            sx={{ px: 0.5, minWidth: 0 }}
          >
            {historyOpen ? 'Hide history' : `History (${pr.trail.length})`}
          </Button>
          <Collapse in={historyOpen} unmountOnExit>
            <Box component="ul" id={historyId} sx={{ listStyle: 'none', m: 0, mt: 0.5, p: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
              {[...pr.trail].reverse().map((t, i) => (
                <Box component="li" key={i} sx={{ fontSize: 14, lineHeight: 1.5 }}>
                  <Muted size={13.5}>
                    {fmtWhen(t.at)}
                    {t.by ? ` · ${member(t.by).short}` : ''}
                  </Muted>
                  <Box>{t.text}</Box>
                </Box>
              ))}
            </Box>
          </Collapse>
        </Box>
      </Block>
    </Box>
  );
}
