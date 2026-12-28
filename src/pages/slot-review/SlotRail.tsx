import { Box, ButtonBase, Typography } from '@mui/material';
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { fmtShort } from '@/domain/dates';
import { useStore } from '@/state/store';
import { useTones, type ToneName } from '@/components/ui';
import { DesignNote } from '@/notes/DesignNote';
import { useBoardUi } from './boardUi';
import type { RailGroup, RailRow } from './rail';
import { expiryText, slotsText } from './parts';
import { freeSlots, holdersOf } from './reasons';

// SR41: By Slot's left column, one row per cohort, most urgent first: Expiring within 7 days,
// Open, Reopens soon, Paused by sponsor (only what someone on this week's list fits). It works
// like the patient list: one selected row with a border in its group's color, J / K and the
// arrows. Each row: the cohort, its deadline or slots, and who it is recommended to or matched
// with (or who fits it when it reopens).

export function SlotRail({ groups, hidden, expiringSlots }: { groups: RailGroup[]; hidden: number; expiringSlots: number }) {
  const ui = useBoardUi();
  const listRef = useRef<HTMLDivElement>(null);
  const sel = ui.slotId;

  useEffect(() => {
    if (!sel) return;
    window.requestAnimationFrame(() => listRef.current?.querySelector(`[data-oid="${sel}"]`)?.scrollIntoView({ block: 'nearest' }));
  }, [sel]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const order = ui.slotOrder;
    const i = order.indexOf(sel ?? '');
    const next = order[Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), order.length - 1)];
    if (!next) return;
    ui.selectSlot(next);
    window.requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-oid="${next}"]`)?.focus());
  };

  return (
    <Box
      component="section"
      aria-label="Slots"
      sx={{ flex: 1, width: '100%', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', border: 1, borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper', overflow: 'hidden' }}
    >
      <Box sx={{ px: 1.5, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
        <Typography component="h2" sx={{ fontSize: 17, fontWeight: 700, lineHeight: 1.3 }}>
          {expiringSlots ? `${expiringSlots} slot${expiringSlots === 1 ? '' : 's'} expiring in the next 7 days` : 'No slots expiring in the next 7 days'}
          <DesignNote id="SR41" />
        </Typography>
      </Box>
      <Box ref={listRef} data-scroll-col="" onKeyDown={onKeyDown} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 1, pb: 1 }}>
        {groups.map((g) => (
          <RailGroupView key={g.key} group={g} />
        ))}
        {hidden ? (
          <Box sx={{ px: 0.75, pt: 1.5, fontSize: 13, lineHeight: 1.45, color: 'text.secondary' }}>
            {hidden} more cohort{hidden === 1 ? '' : 's'} not shown: full, or paused with nobody on this week's list who fits.
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}

function RailGroupView({ group: g }: { group: RailGroup }) {
  const tones = useTones();
  const t = tones[g.tone];
  const id = `rail-group-${g.key}`;
  return (
    <Box component="section" aria-labelledby={id} sx={{ mt: 1.25 }}>
      <Typography
        component="h3"
        id={id}
        sx={{ px: 0.75, pb: 0.5, fontSize: 12.5, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: g.tone === 'grey' ? 'text.secondary' : t.fg, lineHeight: 1.35 }}
      >
        {g.title} ({g.rows.length})
      </Typography>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        {g.rows.map((r) => (
          <RailRowView key={r.ov.opening.id} row={r} tone={g.tone} groupKey={g.key} />
        ))}
      </Box>
    </Box>
  );
}

/** Who the cohort's slot is recommended to or matched with, one line in that status's color. */
function useHolderLines(r: RailRow): { text: string; tone: ToneName }[] {
  const { board } = useStore();
  const ui = useBoardUi();
  const oid = r.ov.opening.id;
  if (r.ov.opening.state !== 'open') {
    return r.fitters.length ? [{ text: `Fits when it reopens: ${r.fitters.map(ui.nameOf).join(', ')}`, tone: 'grey' }] : [];
  }
  const holders = holdersOf(board, oid);
  const lines: { text: string; tone: ToneName }[] = holders.map((h) => {
    const name = ui.nameOf(h.patientId);
    if (h.matched) return h.pending ? { text: `Provisionally Matched: ${name}`, tone: 'amber' } : { text: `Confirmed: ${name}`, tone: 'green' };
    return { text: `Recommended: ${name} · not yet matched`, tone: 'blue' };
  });
  const free = freeSlots(board, oid, holders);
  if (free > 0) lines.push({ text: `${free} free · nobody recommended`, tone: 'grey' });
  return lines;
}

function RailRowView({ row: r, tone, groupKey }: { row: RailRow; tone: ToneName; groupKey: RailGroup['key'] }) {
  const ui = useBoardUi();
  const tones = useTones();
  const t = tones[tone];
  const o = r.ov.opening;
  const selected = ui.slotId === o.id;
  const lines = useHolderLines(r);
  const second =
    groupKey === 'expiring' || (groupKey === 'open' && o.expiresOn)
      ? `Expires ${expiryText(o.expiresOn!)}`
      : groupKey === 'open'
        ? slotsText(r.ov)
        : groupKey === 'reopens'
          ? `Reopens ${fmtShort(o.opensOn!)} · ${o.slotsTotal} slot${o.slotsTotal === 1 ? '' : 's'}`
          : `${o.opensOn ? `Reopens ${fmtShort(o.opensOn)}` : 'No reopen date'} · ${o.slotsTotal} slot${o.slotsTotal === 1 ? '' : 's'} when it reopens`;
  const secondColor = groupKey === 'expiring' ? t.fg : 'text.secondary';
  return (
    <Box component="li">
      <ButtonBase
        data-oid={o.id}
        aria-current={selected ? 'true' : undefined}
        onClick={() => ui.selectSlot(o.id)}
        sx={{
          width: '100%',
          display: 'block',
          textAlign: 'left',
          px: 1.25,
          py: 0.875,
          borderRadius: 1.5,
          border: '2px solid',
          borderColor: selected ? t.solid : 'transparent',
          bgcolor: selected ? t.bg : 'transparent',
          fontFamily: 'inherit',
          color: 'text.primary',
          '&:hover': { bgcolor: selected ? t.bg : 'action.hover' },
          '&.Mui-focusVisible': { outline: `2px solid ${t.solid}`, outlineOffset: 1 },
        }}
      >
        <Box sx={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.35 }}>{r.ov.short}</Box>
        <Box sx={{ fontSize: 14, lineHeight: 1.4, fontWeight: groupKey === 'expiring' ? 700 : 500, color: secondColor }}>{second}</Box>
        {lines.map((l) => (
          <Box key={l.text} sx={{ fontSize: 14, lineHeight: 1.4, fontWeight: 600, color: l.tone === 'grey' ? 'text.secondary' : tones[l.tone].fg }}>
            {l.text}
          </Box>
        ))}
      </ButtonBase>
    </Box>
  );
}
