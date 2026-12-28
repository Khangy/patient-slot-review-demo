import { Box, Button, Divider, IconButton, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem, Paper, Switch, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { BoardNames, UserId } from '@/domain/types';
import { TEAM } from '@/domain/seed';
import { fmtTime } from '@/domain/dates';
import { planCounts } from '@/domain/board';
import { boardMrn, boardName, member } from '@/domain/names';
import { useStore } from '@/state/store';
import { useToast } from '@/components/Toast';
import { useTones } from '@/components/ui';
import { DesignNote } from '@/notes/DesignNote';
import { BoardUiContext, DETAIL_HEADING_ID, useBoardUi, type BoardUi, type BoardView, type StepsFor } from './boardUi';
import { buildPatientList } from './agenda';
import { buildRail } from './rail';
import { PatientList } from './PatientList';
import { SlotRail } from './SlotRail';
import { PatientDetail } from './PatientDetail';
import { SlotView } from './SlotView';
import { MeetingLogBar } from './MeetingLog';
import { ExportSummaryDialog, FinishMeetingDialog, RunSnapshotDialog } from './dialogs';
import { MatrixView } from './MatrixView';
import { BoardActionsProvider } from './BoardActions';

// Patient Slot Review (the boss's Dec 10 mockups): the Thursday New Patient Meeting on one
// projected screen. On top, the plan band: the recommended plan in one line ("3 of 6 patients
// matched · 3 of 3 open slots used") and the one main button, Finish Meeting → Confirm Matches
// (SR33). Then the view switch (SR20): By Patient walks the patient list, grouped by where each
// patient stands (SR34) in the walk order frozen at the snapshot (SR16, SR44); By Slot walks the
// cohorts, most urgent first (SR41); Matrix shows every patient against every open slot. The
// meeting log is one line at the foot of the detail pane (SR43). Run snapshot freezes the plan
// until Finish (SR13); after it the board is read-only until the next snapshot (SR18).

const TEAM_IDS = TEAM.map((m) => m.id) as string[];
const LARGE = 1.2;

export function SlotReviewPage() {
  const { state, board, me } = useStore();
  const [params, setParams] = useSearchParams();
  const settings = state.settings;
  const [query, setQueryState] = useState('');
  // By Slot opened from a patient: "Back to" returns to them. Not in the URL: it is only a way back.
  const [cameFrom, setCameFrom] = useState<string | null>(null);
  const lastSlot = useRef<string | null>(null);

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
  const view: BoardView = viewParam === 'slot' || viewParam === 'matrix' ? viewParam : 'patient';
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

  // The list keeps the selected patient while a search would hide them.
  const selected = pidParam && board.patientById[pidParam]?.agenda ? pidParam : null;
  const { groups, order } = useMemo(() => buildPatientList(board, { query, stepsFor, nameOf, keep: selected }), [board, query, stepsFor, nameOf, selected]);
  const fullOrder = useMemo(() => board.agendaOrder.map((e) => e.patientId), [board]);
  const patientId = selected ?? order[0] ?? null;

  const firstOf = useCallback(
    (o: { query?: string; stepsFor?: StepsFor }) => {
      const next = buildPatientList(board, { query: o.query ?? query, stepsFor: o.stepsFor ?? stepsFor, nameOf }).order;
      return patientId && next.includes(patientId) ? patientId : next[0] ?? null;
    },
    [board, query, stepsFor, nameOf, patientId],
  );

  // By Slot: the rail, and the cohort in the pane (the first of the rail when none is chosen).
  const rail = useMemo(() => buildRail(board), [board]);
  const slotParam = params.get('slot');
  const validSlot = view === 'slot' && slotParam && board.openingById[slotParam] ? slotParam : null;
  const slotId = view === 'slot' ? validSlot ?? rail.order[0] ?? null : null;
  if (slotId) lastSlot.current = slotId;
  // a cohort opened from a patient may not be on the rail (paused, nobody fits): it still pages from the rail
  const slotOrder = slotId && !rail.order.includes(slotId) ? [...rail.order, slotId] : rail.order;

  const m = state.meeting;
  // Run Patient Slot Review (Dec 18 answer, SR46): only its holder runs the meeting; everyone else
  // sees the board read-only. After Finish it is read-only for everyone until the next snapshot.
  const canRun = !!me.runsReview;
  const finished = m.status !== 'open';
  const locked = finished || !canRun;
  const lockReason = finished
    ? `The meeting finished at ${fmtTime(m.finishedAt ?? m.snapshotAt)}${m.finishedBy ? ` (${member(m.finishedBy).short})` : ''}. Run snapshot to start the next one.`
    : !canRun
      ? runPermissionText(me.short)
      : '';
  const lockShort = finished ? 'Read-only: the meeting finished' : !canRun ? 'Read-only: needs Run Patient Slot Review' : '';

  const ui = useMemo<BoardUi>(
    () => ({
      view,
      setView: (v) => {
        setCameFrom(null);
        setParam({ view: v === 'patient' ? null : v, slot: v === 'slot' ? lastSlot.current : null });
      },
      patientId,
      slotId,
      cameFromPatient: view === 'slot' ? cameFrom : null,
      selectPatient: (id) => {
        setCameFrom(null);
        setParam({ view: null, patient: id, slot: null });
      },
      openSlot: (oid) => {
        if (view === 'patient') setCameFrom(patientId);
        else if (view === 'matrix') setCameFrom(null);
        setParam({ view: 'slot', slot: oid });
      },
      selectSlot: (oid) => setParam({ slot: oid }),
      backToPatient: () => {
        setCameFrom(null);
        setParam({ view: null, slot: null });
      },
      order,
      fullOrder,
      step: (dir) => {
        const i = patientId ? order.indexOf(patientId) : -1;
        const next = i < 0 ? order[0] : order[i + dir];
        if (next) setParam({ patient: next });
      },
      slotOrder,
      stepSlot: (dir) => {
        const i = slotId ? slotOrder.indexOf(slotId) : -1;
        const next = i < 0 ? slotOrder[0] : slotOrder[i + dir];
        if (next) setParam({ slot: next });
      },
      stepsFor,
      setStepsFor: (s) => setParam({ steps: s === 'everyone' ? null : s, patient: firstOf({ stepsFor: s }) }),
      query,
      setQuery: (q) => {
        setQueryState(q);
        const first = firstOf({ query: q });
        if (first !== patientId) setParam({ patient: first });
      },
      nameOf,
      mrnOf,
      focusDetail: () => window.setTimeout(() => document.getElementById(DETAIL_HEADING_ID)?.focus(), 80),
      canRun,
      locked,
      lockReason,
      lockShort,
    }),
    [view, patientId, slotId, cameFrom, order, fullOrder, slotOrder, stepsFor, query, nameOf, mrnOf, setParam, firstOf, canRun, locked, lockReason, lockShort],
  );

  // J / K and the Left / Right arrows walk patients in By Patient and cohorts in By Slot, when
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
      if (ui.view === 'slot') ui.stepSlot(dir);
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
            minHeight: { md: Math.round(560 / zoom) },
          }}
        >
          <PlanBand />
          <ViewStrip />
          {view === 'matrix' ? (
            <>
              <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                <MatrixView />
              </Box>
              <MeetingLogBar />
            </>
          ) : (
            <Box
              sx={{
                flex: 1,
                minHeight: 0,
                display: 'grid',
                // a fixed left column: searching never changes its width
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '320px minmax(0, 1fr)' },
                gridTemplateRows: { xs: 'auto auto', md: 'minmax(0, 1fr)' },
                gap: 1.5,
              }}
            >
              <Box sx={{ minWidth: 0, minHeight: 0, maxHeight: { xs: '55vh', md: 'none' }, display: 'flex' }}>
                {view === 'slot' ? <SlotRail groups={rail.groups} hidden={rail.hidden} expiringSlots={rail.expiringSlots} /> : <PatientList groups={groups} />}
              </Box>
              <Box sx={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                <DetailPane />
                <MeetingLogBar />
              </Box>
            </Box>
          )}
        </Box>
      </BoardActionsProvider>
    </BoardUiContext.Provider>
  );
}

// ── The detail pane: one patient, or one cohort ─────────────────────────

function DetailPane() {
  const ui = useBoardUi();
  const ref = useRef<HTMLDivElement>(null);
  // a new patient (or cohort) starts at the top
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [ui.patientId, ui.slotId, ui.view]);
  const slot = ui.view === 'slot';
  return (
    <Paper
      ref={ref}
      variant="outlined"
      component="section"
      aria-label={slot ? 'Slot detail' : 'Patient detail'}
      data-scroll-col=""
      sx={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto', borderRadius: 2, p: { xs: 2, md: 2.5 } }}
    >
      {/* Fills the pane on a laptop or a wide monitor; capped only past 1400px, where the
          actions would drift too far from their sentence (SR21) */}
      <Box sx={{ maxWidth: 1400 }}>
        {slot ? (
          ui.slotId ? (
            <SlotView openingId={ui.slotId} />
          ) : (
            <Empty title="No slot here" text="No cohort is open, expiring or waiting for someone on this week's list." />
          )
        ) : ui.patientId ? (
          <PatientDetail patientId={ui.patientId} />
        ) : (
          <Empty title="Nobody here" text="Nobody on the list matches. Clear the search in the list." />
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

// ── The plan band (SR33): the plan in one line, the meeting, ⋯ and the one main button ──

const NAMES: { value: BoardNames; label: string; hint: string }[] = [
  { value: 'full', label: 'Full names', hint: '"Priya Nair" and the MRN' },
  { value: 'meeting', label: 'Meeting form', hint: '"Priya N." and the last 4 of the MRN' },
  { value: 'masked', label: 'Follow the Profile switch', hint: 'Masked like the Patients list' },
];

/** Why someone without Run Patient Slot Review sees the board read-only (Dec 18 answer, SR46). */
function runPermissionText(who: string): string {
  const holders = TEAM.filter((x) => x.runsReview).map((x) => x.short);
  return `View only for ${who}: running the meeting (Run snapshot, matching, declining, Finish Meeting) needs the Run Patient Slot Review permission, held by ${holders.join(', ') || 'nobody yet'}. Switch Viewing as to see it.`;
}

function PlanBand() {
  const { state, board, actions, me } = useStore();
  const ui = useBoardUi();
  const toast = useToast();
  const [moreMenu, setMoreMenu] = useState<HTMLElement | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [runOpen, setRunOpen] = useState(false);
  const m = state.meeting;
  const open = m.status === 'open';
  const c = planCounts(board);

  const run = () => {
    setRunOpen(false);
    const r = actions.runSnapshot();
    if (r.ok) toast(`Snapshot saved ${fmtTime(r.at)}: ${r.proposals} recommendation${r.proposals === 1 ? '' : 's'}. A new meeting is open.`);
    ui.focusDetail();
  };

  const finish = () => {
    const s = actions.finishMeeting();
    setFinishOpen(false);
    const matches = s.committed.length + s.placed.length;
    toast(
      `Matches confirmed: ${matches} match${matches === 1 ? '' : 'es'}${s.placed.length ? ` (${s.placed.length} by hand)` : ''}, ${s.dismissed.length} declined${s.removed.length ? `, ${s.removed.length} removed from review` : ''}. Run snapshot starts the next meeting.`,
    );
    ui.focusDetail();
  };

  return (
    <Paper variant="outlined" sx={{ px: 2, py: 1.25, borderRadius: 2, display: 'flex', alignItems: 'center', columnGap: 2, rowGap: 1, flexWrap: 'wrap' }}>
      <Typography component="h1" sx={visuallyHidden}>
        Patient Slot Review
      </Typography>
      <Box sx={{ flex: 1, minWidth: 280 }}>
        <Typography sx={{ fontSize: 12.5, fontWeight: 800, letterSpacing: '0.1em', color: 'text.secondary', lineHeight: 1.4 }}>
          {c.confirmed ? 'CONFIRMED AT THE MEETING' : 'RECOMMENDED PLAN'}
          <DesignNote id="SR33" />
          <DesignNote id="SR1" />
        </Typography>
        <Typography aria-live="polite" sx={{ fontSize: { xs: 19, md: 23 }, fontWeight: 700, lineHeight: 1.3 }}>
          {c.matched} of {c.total} patients {c.confirmed ? 'confirmed' : 'matched'} · {c.used} of {c.open} open slots used
        </Typography>
      </Box>
      <Typography sx={{ fontSize: 14.5, color: 'text.secondary', whiteSpace: 'nowrap' }}>
        {open ? `New Patient meeting · Slots as of ${fmtTime(m.snapshotAt)}` : `Meeting finished ${fmtTime(m.finishedAt ?? m.snapshotAt)}${m.finishedBy ? ` · ${member(m.finishedBy).short}` : ''}`}
        {ui.canRun ? '' : ' · View only'}
        <DesignNote id="SR13" />
      </Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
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
        {/* SR24: Finish and Run snapshot share one spot; never a locked Run snapshot */}
        <Tooltip title={ui.canRun ? '' : runPermissionText(me.short)}>
          <span>
            {open ? (
              <Button variant="contained" size="large" disabled={!ui.canRun} onClick={() => setFinishOpen(true)} sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                Finish Meeting → Confirm Matches
              </Button>
            ) : (
              <Button variant="contained" size="large" disabled={!ui.canRun} onClick={() => setRunOpen(true)} sx={{ fontWeight: 700 }}>
                Run snapshot
              </Button>
            )}
          </span>
        </Tooltip>
        <DesignNote id="SR24" />
        <DesignNote id="SR46" />
      </Box>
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
      <ExportSummaryDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      {finishOpen ? <FinishMeetingDialog onClose={() => setFinishOpen(false)} onConfirm={finish} /> : null}
      {runOpen ? <RunSnapshotDialog onClose={() => setRunOpen(false)} onConfirm={run} /> : null}
    </Paper>
  );
}

// ── The view switch (SR20) ──────────────────────────────────────────────

function ViewStrip() {
  const ui = useBoardUi();
  const tones = useTones();
  const t = tones.teal;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={ui.view}
        onChange={(_, v: BoardView | null) => v && ui.setView(v)}
        aria-label="View"
        sx={{
          '& .MuiToggleButton-root': { textTransform: 'none', fontSize: 15, fontWeight: 500, px: 2, py: 0.5, color: 'text.primary' },
          '& .MuiToggleButton-root.Mui-selected': { bgcolor: t.bg, color: t.fg, fontWeight: 700, '&:hover': { bgcolor: t.bg } },
        }}
      >
        <ToggleButton value="patient">By Patient</ToggleButton>
        <ToggleButton value="slot">By Slot</ToggleButton>
        <ToggleButton value="matrix">Matrix</ToggleButton>
      </ToggleButtonGroup>
      <DesignNote id="SR20" />
      <DesignNote id="SR36" />
    </Box>
  );
}
