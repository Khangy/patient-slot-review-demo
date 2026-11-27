import { useEffect, useLayoutEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useStore } from '@/state/store';
import { StoreProvider as V1StoreProvider, useStore as useV1Store } from '@v1/state/store';
import { ToastProvider as V1ToastProvider } from '@v1/components/Toast';
import { SlotReviewPage } from '@v1/pages/slot-review/SlotReviewPage';
import { PatientsPage } from '@v1/pages/patients/PatientsPage';
import { PatientPage } from '@v1/pages/patients/PatientPage';
import { V1_RESET_EVENT } from './reset';

// The "Slot Review (Nov 20)" tab: the board as it was on GitHub Pages on Nov 20 (commit
// f181c4a), kept beside the new one for comparison. src/v1 is that commit's src with its
// imports moved to @v1 and its links moved under /v1, nothing else changed. It keeps its own
// data (localStorage psr-demo-state-v8), so decisions there do not reach the new board. The
// app bar's settings (Viewing as, Design notes, PII, dark mode) and Reset demo apply to both.

function SharedSettings() {
  const { state } = useStore();
  const v1 = useV1Store();
  const { viewingAs, showPii, showDesignNotes, themeMode } = state.settings;
  const s = v1.state.settings;
  const differs = s.viewingAs !== viewingAs || s.showPii !== showPii || s.showDesignNotes !== showDesignNotes || s.themeMode !== themeMode;
  // before paint, so the tab never shows with the other person or the other theme
  useLayoutEffect(() => {
    if (differs) v1.actions.setSettings({ viewingAs, showPii, showDesignNotes, themeMode });
  }, [differs, viewingAs, showPii, showDesignNotes, themeMode, v1.actions]);

  useEffect(() => {
    const reset = () => v1.actions.resetDemo();
    window.addEventListener(V1_RESET_EVENT, reset);
    return () => window.removeEventListener(V1_RESET_EVENT, reset);
  }, [v1.actions]);
  return null;
}

export function V1Root() {
  return (
    <V1StoreProvider>
      <SharedSettings />
      <V1ToastProvider>
        <Routes>
          <Route path="slot-review" element={<SlotReviewPage />} />
          <Route path="patients" element={<PatientsPage />} />
          <Route path="patients/:patientId" element={<PatientPage />} />
          <Route path="*" element={<Navigate to="/v1/slot-review" replace />} />
        </Routes>
      </V1ToastProvider>
    </V1StoreProvider>
  );
}
