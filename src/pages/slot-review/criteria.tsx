import { Box, Link, Popover, Typography } from '@mui/material';
import CancelIcon from '@mui/icons-material/Cancel';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import HelpIcon from '@mui/icons-material/Help';
import { useId, useState } from 'react';
import type { CheckOutcome, Match } from '@/domain/matching';
import { useTones } from '@/components/ui';
import { DesignNote } from '@/notes/DesignNote';

// SR38: the criteria behind a match, out of the way. The card says it in one line ("Meets all 6
// key criteria · See criteria"); See criteria opens a list of each criterion with what the trial
// wants, what the record has, and met / not met / unknown. It replaces the rationale chips (SR26),
// which the boss found too busy for clinicians.

const GLYPH: Record<CheckOutcome, string> = { met: '✓', not_met: '✗', unknown: '?' };
const WORD: Record<CheckOutcome, string> = { met: 'Met', not_met: 'Not met', unknown: 'Unknown' };

export function CriteriaLine({ match, title, size = 15 }: { match?: Match; title: string; size?: number }) {
  const tones = useTones();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const id = useId();
  const checks = match?.checks ?? [];
  if (!checks.length) return null;
  const n = checks.length;
  const notMet = checks.filter((c) => c.outcome === 'not_met').length;
  const unknown = checks.filter((c) => c.outcome === 'unknown').length;
  const met = n - notMet - unknown;
  const text = notMet
    ? `Misses ${notMet} of ${n} key criteria`
    : unknown
      ? `Meets ${met} of ${n} key criteria · ${unknown} to confirm`
      : `Meets all ${n} key criteria`;
  const tone = notMet ? tones.red : unknown ? tones.amber : tones.green;
  const Icon = notMet ? CancelIcon : unknown ? HelpIcon : CheckCircleIcon;
  const color = (o: CheckOutcome) => (o === 'met' ? tones.green.fg : o === 'not_met' ? tones.red.fg : tones.amber.fg);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', fontSize: size }}>
      <Icon aria-hidden="true" sx={{ fontSize: size + 4, color: tone.solid }} />
      <Box component="span" sx={{ fontWeight: 600 }}>
        {text}
      </Box>
      <Box component="span" aria-hidden="true" sx={{ color: 'text.secondary' }}>
        ·
      </Box>
      <Link
        component="button"
        type="button"
        underline="always"
        aria-haspopup="dialog"
        aria-expanded={anchor ? 'true' : undefined}
        aria-controls={anchor ? id : undefined}
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{ fontSize: size, fontWeight: 600, verticalAlign: 'baseline' }}
      >
        See criteria
      </Link>
      <DesignNote id="SR38" />
      <Popover
        id={id}
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': title, sx: { p: 1.75, maxWidth: 560, width: 'calc(100vw - 32px)' } } }}
      >
        <Typography sx={{ fontWeight: 700, fontSize: 15.5, mb: 1 }}>{title}</Typography>
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
          {checks.map((c, i) => (
            <Box
              component="li"
              key={`${c.label}-${c.trialWants}`}
              sx={{ display: 'grid', gridTemplateColumns: '28px 140px minmax(0, 1fr)', gap: 1, px: 1.25, py: 1, borderTop: i ? 1 : 0, borderColor: 'divider', alignItems: 'baseline' }}
            >
              <Box component="span" sx={{ fontWeight: 800, fontSize: 16, color: color(c.outcome), textAlign: 'center' }} aria-label={WORD[c.outcome]} role="img">
                {GLYPH[c.outcome]}
              </Box>
              <Box component="span" sx={{ fontWeight: 600, fontSize: 14 }}>
                {c.label}
              </Box>
              <Box sx={{ fontSize: 14, lineHeight: 1.45 }}>
                <Box>
                  <Box component="span" sx={{ color: 'text.secondary' }}>
                    Trial:
                  </Box>{' '}
                  {c.trialWants}
                </Box>
                <Box>
                  <Box component="span" sx={{ color: 'text.secondary' }}>
                    Record:
                  </Box>{' '}
                  {c.patientHas}
                  <Box component="span" sx={{ color: color(c.outcome), fontWeight: 600 }}>
                    {' '}
                    · {WORD[c.outcome].toLowerCase()}
                  </Box>
                </Box>
              </Box>
            </Box>
          ))}
        </Box>
      </Popover>
    </Box>
  );
}
