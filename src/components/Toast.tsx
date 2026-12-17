import { Button, Snackbar } from '@mui/material';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

interface ToastOptions {
  actionLabel?: string;
  onAction?: () => void;
  /** ms; default 6000, or 10000 with an action (Undo needs time to reach) */
  duration?: number;
}

type ToastFn = (message: string, options?: ToastOptions) => void;

const ToastContext = createContext<ToastFn>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ key: number; message: string; options?: ToastOptions } | null>(null);
  const show = useCallback<ToastFn>((message, options) => setToast({ key: Date.now(), message, options }), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <Snackbar
        key={toast?.key}
        open={!!toast}
        autoHideDuration={toast?.options?.duration ?? (toast?.options?.actionLabel ? 10000 : 6000)}
        onClose={(_, reason) => reason !== 'clickaway' && setToast(null)}
        message={toast?.message}
        // Bottom centre, wide and low, so it lies on the board's meeting log bar, which only
        // repeats the toast while it shows. Earlier spots each hid something: narrow at the bottom
        // centre it rose over the detail pane's step buttons (SR21), at the top it covered the
        // plan band's counts (SR33), and at the bottom left the end of the patient list (Dec 17).
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        // Under dialogs (MUI modal 1300), so a dialog opened right after a toast is not covered.
        sx={{ zIndex: 1250, bottom: { sm: 14 }, maxWidth: { sm: 680 } }}
        action={
          toast?.options?.actionLabel ? (
            <Button
              color="inherit"
              size="small"
              sx={{ fontWeight: 700 }}
              onClick={() => {
                toast.options?.onAction?.();
                setToast(null);
              }}
            >
              {toast.options.actionLabel}
            </Button>
          ) : undefined
        }
      />
    </ToastContext.Provider>
  );
}

/** toast('Accepted.', { actionLabel: 'Undo', onAction }) */
export const useToast = () => useContext(ToastContext);
