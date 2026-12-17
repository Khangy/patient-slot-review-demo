import { Box, Tooltip } from '@mui/material';
import { Fragment, useMemo, type ReactElement } from 'react';
import { placeCheck, simulateMove, type Stage } from '@/domain/board';
import { useStore } from '@/state/store';
import { useTones } from '@/components/ui';
import { STAGES } from '@/components/statusMeta';
import { useBoardUi } from './boardUi';
import { combinedSentence, consequenceOf, consequenceSentence, type Consequence } from './reasons';

// Pieces of the boss's cards (Dec 10 mockups) shared by By Patient and By Slot: the five-stage
// stepper, the "Why recommended" box, the footer note, and the consequence of a match by hand.

/** SR35: Recommended › Provisional Match › Confirmed › Patient Accepted › Screen Pass / Screen Fail. */
export function StageStepper({ stage }: { stage: Stage }) {
  const tones = useTones();
  return (
    <Box component="ol" aria-label="Stage" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
      {STAGES.map((s, i) => {
        const t = tones[s.tone];
        const current = i === stage;
        const done = i < stage;
        return (
          <Fragment key={s.label}>
            {i ? (
              <Box component="li" aria-hidden="true" sx={{ color: 'text.disabled', fontSize: 15, px: 0.25 }}>
                ›
              </Box>
            ) : null}
            <Box
              component="li"
              aria-current={current ? 'step' : undefined}
              sx={(theme) => ({
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.5,
                height: 30,
                px: 1.25,
                borderRadius: 999,
                border: '1.5px solid',
                borderColor: current ? t.solid : 'divider',
                bgcolor: current ? t.solid : 'transparent',
                color: current ? (theme.palette.mode === 'dark' ? '#0F172A' : '#fff') : done ? 'text.primary' : 'text.secondary',
                fontSize: 14,
                fontWeight: current ? 700 : 500,
                whiteSpace: 'nowrap',
              })}
            >
              {done ? (
                <Box component="span" aria-hidden="true" sx={{ color: t.fg, fontWeight: 800 }}>
                  ✓
                </Box>
              ) : null}
              {s.label}
            </Box>
          </Fragment>
        );
      })}
    </Box>
  );
}

/** The inset box: "Why recommended: …", then "Alternate: …" (on its own line, or inline for By Slot). */
export function WhyBox({ title, why, alternates, inline = false }: { title: string; why: string; alternates?: string; inline?: boolean }) {
  return (
    <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: 'action.hover', fontSize: 16, lineHeight: 1.55, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <Box>
        <Box component="b" sx={{ fontWeight: 700 }}>
          {title}:
        </Box>{' '}
        {why}
        {inline && alternates ? ` ${alternates}` : ''}
      </Box>
      {!inline && alternates ? <Box>{alternates}</Box> : null}
    </Box>
  );
}

export const FLEXIBLE_NOTE = 'Provisional matches stay flexible until Confirm Matches to improve enrollment.';

/** The consequence of matching one patient into one slot by hand, priced once per board. */
export function useConsequence(patientId: string, openingId: string): Consequence | null {
  const { state, board, me, now } = useStore();
  const ui = useBoardUi();
  return useMemo(() => {
    if (!placeCheck(board, patientId, openingId).ok) return null;
    const c = simulateMove(state, board, patientId, openingId, me.id, now());
    return c ? consequenceOf({ board, state, nameOf: ui.nameOf }, c) : null;
  }, [state, board, patientId, openingId, me.id, now, ui.nameOf]);
}

/** The consequences of several slots for one patient: one combined sentence when they are alike (the mockup), else one per slot. */
export function useConsequences(patientId: string, openingIds: string[]): { combined?: string; each: Record<string, string> } {
  const { state, board, me, now } = useStore();
  const ui = useBoardUi();
  const key = openingIds.join('|');
  return useMemo(() => {
    const ctx = { board, state, nameOf: ui.nameOf };
    const per = openingIds
      .map((oid) => {
        if (!placeCheck(board, patientId, oid).ok) return null;
        const c = simulateMove(state, board, patientId, oid, me.id, now());
        return c ? { oid, c: consequenceOf(ctx, c) } : null;
      })
      .filter((x): x is { oid: string; c: Consequence } => !!x);
    const combined = per.length === openingIds.length ? combinedSentence(per.map((x) => x.c)) : undefined;
    return { combined, each: Object.fromEntries(per.map((x) => [x.oid, consequenceSentence(x.c)])) };
    // openingIds is read through `key`
  }, [state, board, patientId, key, me.id, now, ui.nameOf]);
}

/** A line of muted text with a tooltip, used when a decision button is disabled and says why. */
export function WhyNot({ reason, children }: { reason: string; children: ReactElement }) {
  return (
    <Tooltip title={reason}>
      <Box component="span" sx={{ display: 'inline-flex' }}>
        {children}
      </Box>
    </Tooltip>
  );
}
