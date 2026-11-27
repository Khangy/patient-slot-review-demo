import { Box, Button, Divider, IconButton, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem, Paper, Switch, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { BoardNames, UserId } from '@/domain/types';
import { TEAM } from '@/domain/seed';
import { fmtTime } from '@/domain/dates';
import { boardMrn, boardName, lastFirst, member } from '@/domain/names';
import { useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { useTone, useTones } from '@/components/ui';
import { DesignNote } from '@/notes/DesignNote';
import { BoardUiContext, DETAIL_HEADING_ID, useBoardUi, type AgendaFilter, type BoardUi, type BoardView, type StepsFor } from './boardUi';
import { buildAgenda } from './agenda';
import { buildRail } from './rail';
import { AgendaList } from './AgendaList';
import { TrialRail } from './TrialRail';
import { PatientDetail } from './PatientDetail';
import { TrialView } from './TrialView';
import { MeetingLogBar } from './MeetingLog';
import { ExportSummaryDialog, FinishMeetingDialog, RunSnapshotDialog } from './dialogs';
import { MatrixView } from './MatrixView';
import { BoardActionsProvider } from './BoardActions';
import { TIP_SLOT } from './parts';

// Patient Slot Review: the Thursday New Patient Meeting on one projected screen (SR11). The
// shell follows the app's Preliminary Slot Allocation Chart: a narrow left column and one large
// detail pane. One explicit view switch (SR20): By patient walks the agenda (grouped by main
// physician, frozen at the snapshot, SR16), By trial walks the trial rail (SR19), Matrix shows
// every agenda patient against every open slot. The meeting log sits collapsed at the bottom
// (SR15). Run snapshot freezes the plan until Finish meeting (SR13); after it the board is
// read-only until the next snapshot (SR18).

const TEAM_IDS = TEAM.map((m) => m.id) as string[];
const FILTERS: AgendaFilter[] = ['decide', 'blocked', 'progress', 'decided'];
const LARGE = 1.2;

export function SlotReviewPage() {
  const { state, board } = useStore();
  const [params, setParams] = useSearchParams();
  const settings = state.settings;
  const [query, setQueryState] = useState('');
  const [trialQuery, setTrialQuery] = useState('');
  // By trial opened from a patient: "Back to" returns to them. Not in the URL: it is only a way back.
  const [cameFrom, setCameFrom] = useState<string | null>(null);
  const lastTrial = useRef<string | null>(null);

  // react-router's functional setSearchParams reads the params from the last render, so two
  // calls in one click would overwrite each other. Patches made in the same tick are merged.
  const pending = useRef<Record<string, string | null> | null>(null);
  const setParam = useCallback(
    (patch: Record<string, string | null>) => {
      if (pending.current) {
        Object.assign(pending.current, patch);
        return;
      }
      pending.current = { ...patch };
      queueMicrotask(() => {
        const all = pending.current ?? {};
        pending.current = null;
        setParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            for (const [k, v] of Object.entries(all)) {
              if (v === null) next.delete(k);
              else next.set(k, v);
            }
            return next;
          },
          { replace: true },
        );
      });
    },
    [setParams],
  );

  const viewParam = params.get('view');
  const view: BoardView = viewParam === 'trial' || viewParam === 'matrix' ? viewParam : 'patient';
  const filterParam = params.get('filter');
  const filter: AgendaFilter = FILTERS.includes(filterParam as AgendaFilter) ? (filterParam as AgendaFilter) : 'all';
  const stepsParam = params.get('steps');
  const stepsFor: StepsFor = stepsParam && TEAM_IDS.includes(stepsParam) ? (stepsParam as UserId) : 'everyone';
  const pidParam = params.get('patient');

  const nameOf = useCallback(
    (id: string) => {
      const p = board.patientById[id]?.patient;
      return p ? boardName(p, settings.boardNames, settings.showPii) : id;
    },
    [board, settings.boardNames, settings.showPii],
  );
  const mrnOf = useCallback(
    (id: string) => {
      const p = board.patientById[id]?.patient;
      return p ? boardMrn(p, settings.boardNames, settings.showPii) : '';
    },
    [board, settings.boardNames, settings.showPii],
  );
  // chips: the last name when the screen shows full names, else the screen's own (shorter or masked) form
  const shortOf = useCallback(
    (id: string) => {
      const p = board.patientById[id]?.patient;
      if (!p) return id;
      const shown = boardName(p, settings.boardNames, settings.showPii);
      return shown === lastFirst(p) ? p.last : shown;
    },
    [board, settings.boardNames, settings.showPii],
  );

  // The agenda keeps the selected patient listed after a decision moves them out of the filter.
  // Changing the filter or the search picks the first patient of the new list, or nobody.
  const selected = pidParam && board.patientById[pidParam] ? pidParam : null;
  const keep = selected && board.patientById[selected]?.agenda ? selected : null;
  const { groups, order } = useMemo(() => buildAgenda(board, { filter, query, stepsFor, nameOf, keep }), [board, filter, query, stepsFor, nameOf, keep]);
  const fullOrder = useMemo(() => board.agendaOrder.map((e) => e.patientId), [board]);
  const patientId = selected ?? order[0] ?? null;

  const firstOf = useCallback(
    (o: { filter?: AgendaFilter; query?: string; stepsFor?: StepsFor }) => {
      const next = buildAgenda(board, { filter: o.filter ?? filter, query: o.query ?? query, stepsFor: o.stepsFor ?? stepsFor, nameOf }).order;
      return patientId && next.includes(patientId) ? patientId : next[0] ?? null;
    },
    [board, filter, query, stepsFor, nameOf, patientId],
  );

  // By trial: the rail, and the trial in the pane (the first of the rail when none is chosen).
  const trialParam = params.get('trial');
  const validTrial = view === 'trial' && trialParam && state.trials.some((t) => t.id === trialParam) ? trialParam : null;
  const rail = useMemo(() => buildRail(board, state, trialQuery, validTrial), [board, state, trialQuery, validTrial]);
  const trialId = view === 'trial' ? validTrial ?? rail.order[0] ?? null : null;
  if (trialId) lastTrial.current = trialId;
  const oidParam = params.get('opening');
  const openingId = trialId && oidParam && board.openingById[oidParam]?.trial.id === trialId ? oidParam : null;

  // The rail lists undecided trials first, so a decision can move the selected trial down. J / K
  // walk the order as it was when the trial was selected, so the next trial is never skipped.
  const walk = useRef<{ key: string; order: string[] }>({ key: '', order: [] });
  const walkKey = `${trialId}|${trialQuery}|${rail.order.length}`;
  if (walk.current.key !== walkKey || (trialId && !walk.current.order.includes(trialId))) walk.current = { key: walkKey, order: rail.order };
  const trialOrder = walk.current.order;

  const m = state.meeting;
  const locked = m.status !== 'open';
  const lockReason = locked
    ? `The meeting finished at ${fmtTime(m.finishedAt ?? m.snapshotAt)}${m.finishedBy ? ` (${member(m.finishedBy).short})` : ''}. Run snapshot to start the next one.`
    : '';

  const ui = useMemo<BoardUi>(
    () => ({
      view,
      setView: (v) => {
        setCameFrom(null);
        setParam({ view: v === 'patient' ? null : v, trial: v === 'trial' ? lastTrial.current : null, opening: null });
      },
      patientId,
      trialId,
      openingId,
      cameFromPatient: view === 'trial' ? cameFrom : null,
      selectPatient: (id) => {
        setCameFrom(null);
        setParam({ view: null, patient: id, trial: null, opening: null });
      },
      openTrial: (t, o = null) => {
        if (view === 'patient') setCameFrom(patientId);
        else if (view === 'matrix') setCameFrom(null);
        setParam({ view: 'trial', trial: t, opening: o });
      },
      selectTrial: (t) => setParam({ trial: t, opening: null }),
      backToPatient: () => {
        setCameFrom(null);
        setParam({ view: null, trial: null, opening: null });
      },
      order,
      fullOrder,
      step: (dir) => {
        const i = patientId ? order.indexOf(patientId) : -1;
        const next = i < 0 ? order[0] : order[i + dir];
        if (next) setParam({ patient: next });
      },
      trialOrder,
      stepTrial: (dir) => {
        const i = trialId ? trialOrder.indexOf(trialId) : -1;
        const next = i < 0 ? trialOrder[0] : trialOrder[i + dir];
        if (next) setParam({ trial: next, opening: null });
      },
      filter,
      // a filter chip filters the agenda list only: it never changes the view
      setFilter: (f) => setParam({ filter: f === 'all' ? null : f, patient: firstOf({ filter: f }) }),
      stepsFor,
      setStepsFor: (s) => setParam({ steps: s === 'everyone' ? null : s, patient: firstOf({ stepsFor: s }) }),
      query,
      setQuery: (q) => {
        setQueryState(q);
        const first = firstOf({ query: q });
        if (first !== patientId) setParam({ patient: first });
      },
      trialQuery,
      setTrialQuery,
      nameOf,
      shortOf,
      mrnOf,
      focusDetail: () => window.setTimeout(() => document.getElementById(DETAIL_HEADING_ID)?.focus(), 80),
      locked,
      lockReason,
    }),
    [view, patientId, trialId, openingId, cameFrom, order, fullOrder, trialOrder, filter, stepsFor, query, trialQuery, nameOf, shortOf, mrnOf, setParam, firstOf, locked, lockReason],
  );

  // J / K and the Left / Right arrows walk patients in By patient and trials in By trial, when
  // focus is not in a field, a menu or a dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || ui.view === 'matrix') return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]')) return;
      if (document.querySelector('.MuiDialog-root, .MuiPopover-root, .MuiMenu-root')) return;
      if (e.key === 'Escape' && ui.cameFromPatient) {
        ui.backToPatient();
        return;
      }
      const dir = e.key === 'j' || e.key === 'ArrowRight' ? 1 : e.key === 'k' || e.key === 'ArrowLeft' ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      if (ui.view === 'trial') ui.stepTrial(dir);
      else ui.step(dir);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ui]);

  // ⋯ › Large text (SR21): the page at about 1.2x. CSS zoom scales lengths set on the page
  // itself too, so its height is divided back to fill the window exactly.
  const zoom = settings.largeText ? LARGE : 1;

  return (
    <BoardUiContext.Provider value={ui}>
      <BoardActionsProvider>
        <Box
          sx={{
            zoom: zoom === 1 ? undefined : zoom,
            px: { xs: 2, md: 2.5 },
            pt: { xs: 2, md: 1.5 },
            pb: { xs: 2, md: 1.5 },
            display: 'flex',
            flexDirection: 'column',
            gap: 1.25,
            height: { md: `calc((100dvh - var(--appbar-h, 60px)) / ${zoom})` },
            minHeight: { md: Math.round(520 / zoom) },
          }}
        >
          <BoardHeader />
          <ViewStrip />
          {view === 'matrix' ? (
            <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <MatrixView />
            </Box>
          ) : (
            <Box
              sx={{
                flex: 1,
                minHeight: 0,
                display: 'grid',
                // a fixed left column: filtering or searching never changes its width
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '300px minmax(0, 1fr)' },
                gridTemplateRows: { xs: 'auto auto', md: 'minmax(0, 1fr)' },
                gap: 1.5,
              }}
            >
              <Box sx={{ minWidth: 0, minHeight: 0, maxHeight: { xs: '55vh', md: 'none' }, display: 'flex' }}>
                {view === 'trial' ? <TrialRail groups={rail.groups} /> : <AgendaList groups={groups} />}
              </Box>
              <DetailPane />
            </Box>
          )}
          <MeetingLogBar />
        </Box>
      </BoardActionsProvider>
    </BoardUiContext.Provider>
  );
}

// ── The detail pane: one patient, or one trial ──────────────────────────

function DetailPane() {
  const ui = useBoardUi();
  const ref = useRef<HTMLDivElement>(null);
  // a new patient (or trial) starts at the top
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [ui.patientId, ui.trialId, ui.view]);
  const trial = ui.view === 'trial';
  return (
    <Paper
      ref={ref}
      variant="outlined"
      component="section"
      aria-label={trial ? 'Trial detail' : 'Patient detail'}
      data-scroll-col=""
      sx={{ minWidth: 0, minHeight: 0, overflowY: 'auto', borderRadius: 2, p: { xs: 2, md: 2.5 } }}
    >
      {/* SR21: capped so the actions sit near their sentence on a wide screen */}
      <Box sx={{ maxWidth: 1000 }}>
        {trial ? (
          ui.trialId ? (
            <TrialView trialId={ui.trialId} openingId={ui.openingId} />
          ) : (
            <Empty title="No trial here" text="No trial matches the search. Clear it in the rail." />
          )
        ) : ui.patientId ? (
          <PatientDetail patientId={ui.patientId} />
        ) : (
          <Empty title="Nobody here" text="No patient on the agenda matches this filter. Pick another one in the agenda." />
        )}
      </Box>
    </Paper>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <Box sx={{ py: 6, textAlign: 'center' }}>
      <Typography component="h2" id={DETAIL_HEADING_ID} tabIndex={-1} sx={{ fontSize: 18, fontWeight: 700, outline: 'none' }}>
        {title}
      </Typography>
      <Typography color="text.secondary">{text}</Typography>
    </Box>
  );
}

// ── Header: title, then the status pill, the one main button and ⋯ (SR24) ──

const NAMES: { value: BoardNames; label: string; hint: string }[] = [
  { value: 'full', label: 'Full names', hint: '"Nair, Priya" and the MRN' },
  { value: 'meeting', label: 'Meeting form', hint: '"Priya N." and the last 4 of the MRN' },
  { value: 'masked', label: 'Follow the Profile switch', hint: 'Masked like the Patients list' },
];

function BoardHeader() {
  const { state, actions } = useStore();
  const ui = useBoardUi();
  const toast = useToast();
  const green = useTone('green');
  const [moreMenu, setMoreMenu] = useState<HTMLElement | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [runOpen, setRunOpen] = useState(false);
  const m = state.meeting;
  const open = m.status === 'open';
  const snapAt = state.snapshot.at;

  const run = () => {
    setRunOpen(false);
    const r = actions.runSnapshot();
    if (r.ok) toast(`Snapshot saved ${fmtTime(r.at)}: ${r.proposals} proposal${r.proposals === 1 ? '' : 's'}. A new meeting is open.`);
    ui.focusDetail();
  };

  const finish = () => {
    const s = actions.finishMeeting();
    setFinishOpen(false);
    toast(
      `Meeting finished: ${s.committed.length} committed to offer, ${s.placed.length} placed by hand, ${s.dismissed.length} dismissed${s.removed.length ? `, ${s.removed.length} removed from review` : ''}. Run snapshot starts the next one.`,
    );
    ui.focusDetail();
  };

  // SR24: one quiet pill for the meeting's state, just left of the one main button
  const pillTip = open
    ? `The optimizer ran at ${fmtTime(snapAt)}. Its results stay fixed until you finish the meeting.`
    : `Finished${m.finishedBy ? ` by ${member(m.finishedBy).short}` : ''}. The board is read-only until you run the next snapshot.`;

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
      <Typography variant="h4" component="h1" sx={{ flex: 1, minWidth: 240, fontSize: { xs: 22, md: 24 }, lineHeight: 1.2 }}>
        Patient Slot Review
        <DesignNote id="SR1" />
        <DesignNote id="A10" />
      </Typography>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Tooltip title={pillTip} describeChild slotProps={TIP_SLOT}>
          <Box
            role="status"
            tabIndex={0}
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.75,
              px: 1.25,
              height: 32,
              borderRadius: 999,
              border: 1,
              borderColor: 'divider',
              bgcolor: 'background.paper',
              fontSize: 13.5,
              fontWeight: 600,
              color: 'text.secondary',
              whiteSpace: 'nowrap',
              cursor: 'help',
              '&:focus-visible': { outline: `2px solid ${green.solid}`, outlineOffset: 2 },
            }}
          >
            {open ? (
              <Box component="span" aria-hidden="true" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: green.solid }} />
            ) : (
              <LockOutlinedIcon aria-hidden="true" sx={{ fontSize: 16 }} />
            )}
            {open ? `Snapshot ${fmtTime(snapAt)} · Meeting open` : `Meeting finished ${fmtTime(m.finishedAt ?? snapAt)}`}
          </Box>
        </Tooltip>
        <DesignNote id="SR13" />
        <DesignNote id="SR18" />
        {/* SR24: Finish meeting and Run snapshot share one spot; never a locked Run snapshot */}
        {open ? (
          <Button variant="contained" onClick={() => setFinishOpen(true)}>
            Finish meeting…
          </Button>
        ) : (
          <Button variant="contained" onClick={() => setRunOpen(true)}>
            Run snapshot
          </Button>
        )}
        <DesignNote id="SR24" />
        <Tooltip title="More">
          <IconButton
            aria-label="More"
            aria-haspopup="menu"
            aria-expanded={moreMenu ? 'true' : undefined}
            aria-controls={moreMenu ? 'psr-more-menu' : undefined}
            onClick={(e) => setMoreMenu(e.currentTarget)}
            sx={{ border: 1, borderColor: 'divider' }}
          >
            <MoreHorizIcon />
          </IconButton>
        </Tooltip>
        <DesignNote id="A9" />
        <DesignNote id="SR21" />
        <Menu
          id="psr-more-menu"
          anchorEl={moreMenu}
          open={!!moreMenu}
          onClose={() => setMoreMenu(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        >
          <ListSubheader sx={{ lineHeight: '32px', fontWeight: 700 }}>Names on screen</ListSubheader>
          {NAMES.map((n) => (
            <MenuItem
              key={n.value}
              role="menuitemradio"
              aria-checked={state.settings.boardNames === n.value}
              selected={state.settings.boardNames === n.value}
              onClick={() => {
                actions.setSettings({ boardNames: n.value });
                setMoreMenu(null);
              }}
            >
              <ListItemText primary={n.label} secondary={n.hint} />
              {state.settings.boardNames === n.value ? <CheckIcon fontSize="small" sx={{ ml: 2 }} /> : null}
            </MenuItem>
          ))}
          <Divider />
          <MenuItem onClick={() => actions.setSettings({ largeText: !state.settings.largeText })} role="menuitemcheckbox" aria-checked={!!state.settings.largeText}>
            <ListItemText primary="Large text" secondary="This page at about 1.2x, for the projector" />
            <Switch size="small" checked={!!state.settings.largeText} tabIndex={-1} inputProps={{ 'aria-hidden': true }} sx={{ ml: 2 }} />
          </MenuItem>
          <Divider />
          <MenuItem
            onClick={() => {
              setMoreMenu(null);
              setExportOpen(true);
            }}
          >
            <ListItemIcon>
              <ContentCopyIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary="Export summary…" secondary="Plain text for the minutes" />
          </MenuItem>
        </Menu>
      </Box>
      <ExportSummaryDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      {finishOpen ? <FinishMeetingDialog onClose={() => setFinishOpen(false)} onConfirm={finish} /> : null}
      {runOpen ? <RunSnapshotDialog onClose={() => setRunOpen(false)} onConfirm={run} /> : null}
    </Box>
  );
}

// ── The view switch (SR20). After Finish meeting the pill says so (SR24) ──

function ViewStrip() {
  const { board } = useStore();
  const ui = useBoardUi();
  const tones = useTones();
  const t = tones.teal;
  const open = board.counts.openNow;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={ui.view}
        onChange={(_, v: BoardView | null) => v && ui.setView(v)}
        aria-label="View"
        sx={{
          '& .MuiToggleButton-root': { textTransform: 'none', fontSize: 14.5, fontWeight: 500, px: 1.75, py: 0.5, gap: 0.75, color: 'text.primary' },
          '& .MuiToggleButton-root.Mui-selected': { bgcolor: t.bg, color: t.fg, fontWeight: 700, '&:hover': { bgcolor: t.bg } },
        }}
      >
        <ToggleButton value="patient">By patient</ToggleButton>
        <ToggleButton value="trial" aria-label={`By trial, ${open} open slot${open === 1 ? '' : 's'}`}>
          By trial
          <Box component="span" sx={{ fontSize: 12.5, fontWeight: 700, px: 0.75, borderRadius: 999, bgcolor: open ? t.solid : 'action.selected', color: open ? '#fff' : 'text.secondary', lineHeight: '20px' }}>
            {open} open
          </Box>
        </ToggleButton>
        <ToggleButton value="matrix">Matrix</ToggleButton>
      </ToggleButtonGroup>
      <DesignNote id="SR20" />
    </Box>
  );
}
