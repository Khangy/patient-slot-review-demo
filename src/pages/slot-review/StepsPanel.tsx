import { Box, Button, Collapse, TextField, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useState } from 'react';
import { lastUndoableStep, placeReasonLabel, type PatientView } from '@/domain/board';
import { fmtWeekday, fmtWhen } from '@/domain/dates';
import { member } from '@/domain/names';
import { useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { PersonTag, useTone } from '@/components/ui';
import { DesignNote } from '@/notes/DesignNote';
import { currentStep, useBoardUi } from './boardUi';
import { useBoardActions } from './BoardActions';
import { StepDot } from './dialogs';
import { DueText, holdInfo, holdSentence, Muted, Row, SectionLabel } from './parts';

// A confirmed match (or one in pre-screening or screening): its steps with owner, due date and
// consent hold, and its history. The steps open once the meeting confirms the match (SR18); during
// the meeting a provisional match shows only the next steps (SR40). The chain is fixed (SR3, Dec 18):
// labs, pre-screening, the PI's review, the consent visit (within 1 week), then screening. The slot
// is held 14 days for consent and flagged here in its last week. Revert… takes a confirmed match
// back (SR10). A step marked done by mistake has Undo, latest first.

export function StepsPanel({ pv }: { pv: PatientView }) {
  const { actions, me } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const toast = useToast();
  const highlight = useTone('teal');
  const pr = pv.fixedPairing!;
  const step = currentStep(pr);
  const undoable = lastUndoableStep(pr);
  const hold = holdInfo(pr);
  const orange = useTone('orange');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  const historyId = `history-${pr.id}`;
  const how = pr.placedByHand ? `Matched by hand (${placeReasonLabel(pr.placedByHand.reason).toLowerCase()})` : 'Matched';

  return (
    <Box component="section" aria-label="Next steps" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <SectionLabel>
        Next steps
        <DesignNote id="SR3" />
      </SectionLabel>
      <Row sx={{ gap: 1 }}>
        <Box component="span" sx={{ fontSize: 15, flex: 1, minWidth: 220 }}>
          {how} {fmtWhen(pr.decidedAt)} by {member(pr.decidedBy).short}
          {hold ? ` · slot held until ${fmtWeekday(hold.until)} for consent` : ''}
        </Box>
        <Button variant="outlined" color="inherit" onClick={() => act.revert(pr)}>
          Revert…
        </Button>
        <DesignNote id="SR10" />
      </Row>
      {hold?.flagged ? (
        <Box role="note" sx={{ px: 1.5, py: 1, borderRadius: 1.5, border: '1.5px solid', borderColor: orange.border, bgcolor: orange.bg, color: orange.fg, fontSize: 15, fontWeight: 600 }}>
          {holdSentence(hold)}
          <DesignNote id="SR45" />
        </Box>
      ) : null}
      <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {pr.steps.map((s, i) => {
          const done = !!s.doneAt;
          const current = s.id === step?.id;
          const mine = ui.stepsFor !== 'everyone' && s.assignee === ui.stepsFor && !done;
          return (
            <Box component="li" key={s.id} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 0.75, py: 0.5, borderRadius: 1, bgcolor: mine ? highlight.bg : 'transparent' }}>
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
          <Button
            variant={step.assignee === me.id ? 'contained' : 'outlined'}
            onClick={() => {
              actions.completeStep(pr.id, step.id);
              toast(`${step.label}: marked done.`, { actionLabel: 'Undo', onAction: () => actions.undoStep(pr.id, step.id) });
            }}
          >
            Mark {step.label.toLowerCase()} done
          </Button>
          <Button variant="outlined" color="inherit" onClick={() => act.handOff(pr, step)}>
            Hand off…
          </Button>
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
            slotProps={{ htmlInput: { 'aria-label': 'Note on this match' } }}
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
                <Typography component="div" sx={{ fontSize: 14 }}>
                  {t.text}
                </Typography>
              </Box>
            ))}
          </Box>
        </Collapse>
      </Box>
    </Box>
  );
}
