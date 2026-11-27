import { ListItemIcon, ListItemText, Menu, MenuItem, Typography, type PopoverOrigin } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import { TEAM } from '@/domain/seed';
import { canSetMainPhysician, isPhysician, useStore } from '@/state/store';
import { useToast } from './Toast';
import { PersonAvatar } from './ui';

// SR12: one main physician per patient. Physician-role members only can be picked; physicians,
// admins and org owners can set it, everyone else sees the list read-only. Used on the meeting
// board (Assign physician, Change) and in the patient page header. The toast offers Undo; at the
// meeting the change and its Undo also go to the Meeting log.

export function PhysicianMenu({
  patientId,
  patientName,
  anchorEl,
  onClose,
  meeting = false,
  anchorOrigin,
  transformOrigin,
  onChanged,
}: {
  patientId: string;
  /** in the screen's name mode */
  patientName: string;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  /** set at the meeting: logged in the Meeting log, with Undo there */
  meeting?: boolean;
  anchorOrigin?: PopoverOrigin;
  transformOrigin?: PopoverOrigin;
  onChanged?: () => void;
}) {
  const { state, actions, me } = useStore();
  const toast = useToast();
  const current = state.patients.find((p) => p.id === patientId)?.mainPhysicianId ?? null;
  const allowed = canSetMainPhysician(me);
  return (
    <Menu anchorEl={anchorEl} open={!!anchorEl} onClose={onClose} anchorOrigin={anchorOrigin} transformOrigin={transformOrigin}>
      <Typography variant="body2" sx={{ px: 2, pt: 0.5, pb: 1, maxWidth: 300, color: 'text.secondary' }}>
        {allowed
          ? `Main physician for ${patientName}: one per patient.`
          : `Only physicians, admins and org owners can set the main physician. Viewing as ${me.short} (${me.role}).`}
      </Typography>
      {TEAM.filter(isPhysician).map((m) => (
        <MenuItem
          key={m.id}
          disabled={!allowed}
          selected={current === m.id}
          onClick={() => {
            onClose();
            if (current === m.id) return;
            actions.setMainPhysician(patientId, m.id, { meeting });
            toast(`${m.short} is now the main physician for ${patientName}.`, {
              actionLabel: 'Undo',
              onAction: () => actions.setMainPhysician(patientId, current, { meeting, undo: true }),
            });
            onChanged?.();
          }}
        >
          <ListItemIcon>
            <PersonAvatar userId={m.id} size={26} />
          </ListItemIcon>
          <ListItemText primary={m.short} secondary={m.roleLabel} />
          {current === m.id ? <CheckIcon fontSize="small" sx={{ ml: 2 }} aria-label="current" /> : null}
        </MenuItem>
      ))}
    </Menu>
  );
}
