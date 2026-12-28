import { Box, Button, ButtonBase, Collapse, Link } from '@mui/material';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { useState } from 'react';
import type { MeetingLogEntry, MeetingLogKind } from '@/domain/types';
import { fmtWhen } from '@/domain/dates';
import { member } from '@/domain/names';
import { isPendingDecision, useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { useTones, type ToneName } from '@/components/ui';
import { DesignNote } from '@/notes/DesignNote';
import { useBoardUi } from './boardUi';
import { useBoardActions } from './BoardActions';
import { Muted } from './parts';
import { slotWord } from './reasons';

// SR43: the Meeting log is one line at the foot of the detail pane, "Meeting log (2) · Matched
// Eleanor Hughes → Trial B · Matched Priya Nair → Trial A", the decisions standing at this
// meeting, newest first. It expands to the full log: matches, matches by hand, declines,
// removals, main physician changes, undone, and the snapshot events that open and finish a
// meeting. While the meeting is open, a decision's row offers Undo.

const KIND: Record<MeetingLogKind, { tone: ToneName; glyph: string }> = {
  snapshot: { tone: 'teal', glyph: '◆' },
  committed: { tone: 'amber', glyph: '✓' },
  placed: { tone: 'amber', glyph: '✓' },
  dismissed: { tone: 'grey', glyph: '×' },
  undone: { tone: 'grey', glyph: '↺' },
  reverted: { tone: 'red', glyph: '↺' },
  removed: { tone: 'grey', glyph: '−' },
  physician: { tone: 'blue', glyph: '•' },
  finished: { tone: 'teal', glyph: '◆' },
};

export function MeetingLogBar() {
  const { state, board } = useStore();
  const ui = useBoardUi();
  const tones = useTones();
  const [open, setOpen] = useState(false);
  const entries = state.meetingLog;
  // the decisions standing at this meeting, newest first, in a few words each
  const snapAt = state.meeting.snapshotAt;
  const finishedAt = state.meeting.finishedAt;
  // (the demo clock has minute precision: within a minute, the later one in the list is newer)
  const latest = [
    ...state.pairings
      .map((pr, i) => ({ pr, i }))
      .filter(({ pr }) => pr.decidedAt >= snapAt && (!finishedAt || pr.decidedAt <= finishedAt) && !state.meeting.removals.some((r) => r.patientId === pr.patientId))
      .map(({ pr, i }) => ({ at: pr.decidedAt, i, text: `${pr.status === 'dismissed' ? 'Declined' : 'Matched'} ${ui.nameOf(pr.patientId)} → ${slotWord(board, pr.openingId)}` })),
    ...state.meeting.removals.map((r, i) => ({ at: r.at, i: 1000 + i, text: `Removing ${ui.nameOf(r.patientId)} at Finish` })),
  ].sort((a, b) => (a.at === b.at ? b.i - a.i : a.at < b.at ? 1 : -1));

  return (
    <Box component="section" aria-label="Meeting log" sx={{ border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', overflow: 'hidden', flexShrink: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center' }}>
        <ButtonBase
          onClick={() => setOpen((x) => !x)}
          aria-expanded={open}
          aria-controls="meeting-log-list"
          sx={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            px: 1.5,
            py: 0.5,
            minHeight: 40,
            textAlign: 'left',
            fontFamily: 'inherit',
            '&:hover': { bgcolor: 'action.hover' },
            '&.Mui-focusVisible': { outline: `2px solid ${tones.teal.solid}`, outlineOffset: -2 },
          }}
        >
          <ExpandLessIcon aria-hidden="true" sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s', color: 'text.secondary' }} />
          <Box component="span" sx={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 14.5 }}>
            <Box component="b" sx={{ fontWeight: 700 }}>
              Meeting log ({latest.length})
            </Box>
            <Box component="span" sx={{ color: 'text.secondary' }}>
              {latest.length ? latest.map((x) => ` · ${x.text}`).join('') : ' · No decisions yet'}
            </Box>
          </Box>
          <Box component="span" sx={{ fontSize: 14, fontWeight: 600, color: 'primary.main' }}>
            {open ? 'Hide' : 'Show'}
          </Box>
        </ButtonBase>
        <DesignNote id="SR43" />
        <Box sx={{ width: 8 }} />
      </Box>
      <Collapse in={open} unmountOnExit>
        <Box component="ol" id="meeting-log-list" sx={{ listStyle: 'none', m: 0, p: 0, maxHeight: '34vh', overflowY: 'auto', borderTop: 1, borderColor: 'divider' }}>
          {entries.map((e) => {
            const k = KIND[e.kind];
            const divider = e.kind === 'snapshot' || e.kind === 'finished';
            return (
              <Box
                component="li"
                key={e.id}
                sx={{ display: 'flex', alignItems: 'baseline', gap: 1, px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider', bgcolor: divider ? tones.teal.bg : undefined }}
              >
                <Box component="span" aria-hidden="true" sx={{ width: 16, textAlign: 'center', color: tones[k.tone].fg, fontWeight: 700 }}>
                  {k.glyph}
                </Box>
                <Box sx={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: divider ? 600 : 400 }}>
                  {e.patientId ? (
                    <Link component="button" type="button" underline="hover" onClick={() => ui.selectPatient(e.patientId!)} sx={{ fontSize: 14.5, color: 'text.primary', textAlign: 'left' }}>
                      {e.text}
                    </Link>
                  ) : (
                    e.text
                  )}
                </Box>
                <RowUndo entry={e} />
                <Muted size={13.5} sx={{ whiteSpace: 'nowrap' }}>
                  {e.by ? `${member(e.by).short} · ` : ''}
                  {fmtWhen(e.at)}
                </Muted>
              </Box>
            );
          })}
        </Box>
      </Collapse>
    </Box>
  );
}

/** Undo on a log row, while the meeting is open and the decision still stands. */
function RowUndo({ entry: e }: { entry: MeetingLogEntry }) {
  const { state, actions } = useStore();
  const ui = useBoardUi();
  const act = useBoardActions();
  const toast = useToast();
  // only whoever runs the meeting undoes its decisions (Dec 18 answer, SR46)
  if (state.meeting.status !== 'open' || !e.patientId || !ui.canRun) return null;
  let onUndo: (() => void) | null = null;
  if ((e.kind === 'committed' || e.kind === 'placed' || e.kind === 'dismissed') && e.pairingId) {
    const pr = state.pairings.find((x) => x.id === e.pairingId);
    if (pr && isPendingDecision(state, pr)) onUndo = () => act.undo(pr);
  } else if (e.kind === 'removed') {
    const r = state.meeting.removals.find((x) => x.patientId === e.patientId);
    if (r && r.at === e.at) onUndo = () => act.undoRemove(e.patientId!);
  } else if (e.kind === 'physician' && e.physicianTo !== undefined) {
    // only the latest change for this patient, and only while it still stands
    const latest = state.meetingLog.find((x) => x.patientId === e.patientId && (x.kind === 'physician' || (x.kind === 'undone' && x.physicianTo !== undefined)));
    const p = state.patients.find((x) => x.id === e.patientId);
    // not while a removal is pending: a removed patient needs a main physician (SR14)
    const removing = state.meeting.removals.some((r) => r.patientId === e.patientId);
    if (latest?.id === e.id && p?.mainPhysicianId === e.physicianTo && !(removing && !e.physicianFrom)) {
      onUndo = () => {
        actions.setMainPhysician(e.patientId!, e.physicianFrom ?? null, { meeting: true, undo: true });
        toast(`Main physician for ${ui.nameOf(e.patientId!)} back to ${e.physicianFrom ? member(e.physicianFrom).short : 'nobody'}.`);
      };
    }
  }
  if (!onUndo) return null;
  return (
    <Button size="small" variant="outlined" color="inherit" onClick={onUndo} sx={{ py: 0, minWidth: 0, px: 1, flexShrink: 0 }}>
      Undo
    </Button>
  );
}
