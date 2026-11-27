import { Box, ButtonBase, InputAdornment, TextField, Tooltip, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import SearchIcon from '@mui/icons-material/Search';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Trial } from '@/domain/types';
import { trialTags } from '@/domain/matching';
import { fmtShort } from '@/domain/dates';
import { member, openingOwnName } from '@/domain/names';
import { useStore } from '@/state/store';
import { Mono, useTones } from '@/components/ui';
import { DesignNote } from '@/notes/DesignNote';
import { useBoardUi } from './boardUi';
import type { RailGroup, RailGroupKey, RailRow } from './rail';
import { Muted } from './parts';
import { TagChips } from './chips';

// SR19: By trial's left column, in place of the agenda. It looks and behaves like the agenda:
// search (trial name, code or NCT), collapsible groups with sticky headers, one selected row,
// J / K and the arrows. Each row (SR30): the trial's short name with its key biomarker or tumour
// chip, open · proposed · free, and a tick once nothing in it is left to decide. Hover or
// keyboard focus on a row opens a popover with the trial's facts, chips, what is open now and
// what comes later; clicking still selects the trial. "Full / on hold" starts collapsed.

export function TrialRail({ groups }: { groups: RailGroup[] }) {
  const { board } = useStore();
  const ui = useBoardUi();
  const [collapsed, setCollapsed] = useState<Set<RailGroupKey>>(new Set(['full']));
  const listRef = useRef<HTMLDivElement>(null);
  const sel = ui.trialId;
  const c = board.counts;

  // the selected trial's group opens, and its row scrolls into view
  useEffect(() => {
    if (!sel) return;
    const g = groups.find((x) => x.rows.some((r) => r.trial.id === sel));
    if (g && collapsed.has(g.key)) {
      setCollapsed((prev) => {
        const next = new Set(prev);
        next.delete(g.key);
        return next;
      });
    }
    window.requestAnimationFrame(() => listRef.current?.querySelector(`[data-tid="${sel}"]`)?.scrollIntoView({ block: 'nearest' }));
  }, [sel]);

  const toggle = (key: RailGroupKey) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    e.preventDefault();
    const order = ui.trialOrder;
    const i = order.indexOf(sel ?? '');
    const next = order[Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), order.length - 1)];
    if (!next) return;
    ui.selectTrial(next);
    window.requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-tid="${next}"]`)?.focus());
  };

  const shown = groups.reduce((n, g) => n + g.rows.length, 0);

  return (
    <Box
      component="section"
      aria-label="Trials"
      sx={{ flex: 1, width: '100%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', overflow: 'hidden' }}
    >
      <Box sx={{ p: 1.25, display: 'flex', flexDirection: 'column', gap: 1, borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
          <Typography component="h2" sx={{ fontSize: 16, fontWeight: 700, flex: 1 }}>
            Trials
            <DesignNote id="SR19" />
            <DesignNote id="SR30" />
          </Typography>
          <Muted size={13}>{shown} shown</Muted>
        </Box>
        <Box sx={{ fontSize: 13.5, color: 'text.secondary' }}>
          {c.openNow} open now · {c.openingSoon} opening soon · {c.onHold} on hold
          {c.heldForConsent ? ` · ${c.heldForConsent} held for consent` : ''}
          <DesignNote id="SR23" />
        </Box>
        <TextField
          size="small"
          placeholder="Search trial name, code or NCT"
          value={ui.trialQuery}
          onChange={(e) => ui.setTrialQuery(e.target.value)}
          slotProps={{
            input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> },
            htmlInput: { 'aria-label': 'Search trials by name, code or NCT number' },
          }}
        />
      </Box>
      <Box ref={listRef} data-scroll-col="" onKeyDown={onKeyDown} sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {shown === 0 ? (
          <Box sx={{ p: 2 }}>
            <Muted>{ui.trialQuery ? `No trial matches "${ui.trialQuery}".` : 'No trials.'}</Muted>
          </Box>
        ) : null}
        {groups.map((g) => (
          <RailGroupView key={g.key} group={g} open={!collapsed.has(g.key)} onToggle={() => toggle(g.key)} />
        ))}
      </Box>
    </Box>
  );
}

function RailGroupView({ group: g, open, onToggle }: { group: RailGroup; open: boolean; onToggle: () => void }) {
  const id = `rail-group-${g.key}`;
  const left = g.key === 'agenda' ? g.rows.filter((r) => r.undecided).length : 0;
  return (
    <Box component="section" aria-labelledby={`${id}-h`}>
      <Typography component="h3" id={`${id}-h`} sx={{ position: 'sticky', top: 0, zIndex: 2, m: 0 }}>
        <ButtonBase
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={id}
          sx={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            px: 1.25,
            py: 0.875,
            textAlign: 'left',
            fontFamily: 'inherit',
            bgcolor: 'background.paper',
            borderTop: 1,
            borderBottom: 1,
            borderColor: 'divider',
            '&:hover': { filter: 'brightness(0.97)' },
            '&.Mui-focusVisible': { outline: '2px solid', outlineOffset: -2 },
          }}
        >
          <ExpandMoreIcon aria-hidden="true" sx={{ transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform .15s', fontSize: 22, flexShrink: 0 }} />
          <Box component="span" sx={{ fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {g.title}
          </Box>
          <Box component="span" sx={{ flex: 1 }} />
          <Box component="span" sx={{ fontSize: 13.5, color: 'text.secondary', fontWeight: 500, whiteSpace: 'nowrap' }}>
            {g.rows.length}
            {g.key === 'agenda' ? ` · ${left} to decide` : ''}
          </Box>
        </ButtonBase>
      </Typography>
      {open ? (
        <Box component="ul" id={id} sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {g.rows.map((r) => (
            <RailRowView key={r.trial.id} row={r} today={g.key === 'agenda'} />
          ))}
        </Box>
      ) : null}
    </Box>
  );
}

/** "Cohort 2, 3" for openings named Cohort N; otherwise the names, comma-separated. */
function joinOpenings(names: string[]): string {
  if (names.length > 1 && names.every((n) => /^Cohort \S+$/.test(n))) return `Cohort ${names.map((n) => n.slice(7)).join(', ')}`;
  return names.join(', ');
}

/**
 * SR30: what the rail row's popover says, five lines at most and no actions: the trial and its
 * facts, its chips, what is open now (and to whom it is proposed), and what comes later.
 */
function RailPopover({ trial }: { trial: Trial }) {
  const { board } = useStore();
  const ui = useBoardUi();
  const ovs = board.openings.filter((o) => o.trial.id === trial.id);
  const open = ovs.filter((o) => o.opening.state === 'open');
  const now = open.length
    ? open
        .map((o) => {
          const own = openingOwnName(o.opening);
          const who = o.proposed.length ? ` · proposed ${o.proposed.map(ui.nameOf).join('; ')}` : o.unfilled ? ` · ${o.unfilled} free` : o.fixed.length ? ' · held' : '';
          return `${own} · ${o.openNow} open${who}`;
        })
        .join('; ')
    : 'nothing open';
  const held = ovs.filter((o) => o.opening.state === 'on_hold');
  const byNote = new Map<string, string[]>();
  held.forEach((o) => {
    const note = o.opening.opensOn ? `opens ${fmtShort(o.opening.opensOn)}` : 'on hold, no date';
    byNote.set(note, [...(byNote.get(note) ?? []), openingOwnName(o.opening)]);
  });
  const later = [...byNote.entries()].map(([note, names]) => `${joinOpenings(names)} ${note}`).join('; ');
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, py: 0.25 }}>
      <Box sx={{ fontWeight: 700, fontSize: 14 }}>
        {trial.short} · <Mono>{trial.nct}</Mono> · {trial.phase} · PI {member(trial.pi).short}
      </Box>
      <TagChips tags={trialTags(trial)} size="sm" />
      <Box>
        <b>Now:</b> {now}
      </Box>
      {later ? (
        <Box>
          <b>Later:</b> {later}
        </Box>
      ) : null}
    </Box>
  );
}

/** The rail row's chips: the trial's biomarkers, or its tumour type when it has none; two at most. */
function railTags(trial: Trial) {
  const tags = trialTags(trial);
  const bio = tags.filter((t) => t.kind === 'biomarker');
  return (bio.length ? bio : tags).slice(0, 2);
}

function RailRowView({ row: r, today }: { row: RailRow; today: boolean }) {
  const ui = useBoardUi();
  const tones = useTones();
  const t = tones.teal;
  const selected = ui.trialId === r.trial.id;
  const done = today && !r.undecided;
  const counts = r.note && !r.openNow ? r.note : `${r.openNow} open · ${r.proposed} proposed · ${r.free} free`;
  return (
    <Box component="li" sx={{ borderBottom: 1, borderColor: 'divider', bgcolor: selected ? t.bg : 'background.paper', borderLeft: `4px solid ${selected ? t.solid : 'transparent'}` }}>
      <Tooltip
        title={<RailPopover trial={r.trial} />}
        placement="right-start"
        describeChild
        enterDelay={250}
        enterNextDelay={150}
        slotProps={{
          tooltip: {
            sx: {
              bgcolor: 'background.paper',
              color: 'text.primary',
              border: 1,
              borderColor: 'divider',
              boxShadow: 6,
              p: 1.25,
              maxWidth: 400,
              fontSize: 13.5,
              fontWeight: 400,
              lineHeight: 1.45,
            },
          },
        }}
      >
        <ButtonBase
          data-tid={r.trial.id}
          aria-current={selected ? 'true' : undefined}
          aria-label={`${r.trial.short}: ${counts}${done ? ', nothing left to decide' : today ? ', to decide' : ''}`}
          onClick={() => ui.selectTrial(r.trial.id)}
          sx={{
            width: '100%',
            display: 'block',
            textAlign: 'left',
            px: 1.25,
            py: 0.875,
            fontFamily: 'inherit',
            color: 'text.primary',
            '&:hover': { bgcolor: selected ? 'transparent' : 'action.hover' },
            '&.Mui-focusVisible': { outline: `2px solid ${t.solid}`, outlineOffset: -2 },
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.75, overflow: 'hidden' }}>
              <Box component="span" sx={{ fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap' }}>
                {r.trial.short}
              </Box>
              <TagChips tags={railTags(r.trial)} size="sm" sx={{ flexWrap: 'nowrap', overflow: 'hidden' }} />
            </Box>
            {done ? (
              <Box component="span" title="Nothing left to decide" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, fontSize: 12.5, fontWeight: 700, color: tones.green.fg }}>
                <CheckIcon sx={{ fontSize: 18 }} aria-hidden="true" />
                Done
              </Box>
            ) : today ? (
              <Box component="span" sx={{ fontSize: 12.5, fontWeight: 700, color: tones.blue.fg, whiteSpace: 'nowrap' }}>
                To decide
              </Box>
            ) : null}
          </Box>
          <Box sx={{ mt: 0.25, fontSize: 13.5, color: 'text.secondary', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{counts}</Box>
        </ButtonBase>
      </Tooltip>
    </Box>
  );
}
