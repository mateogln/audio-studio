import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Headphones, Minimize2 } from 'lucide-react';
import { ActiveStreamsPanel } from './components/ActiveStreamsPanel';
import { CommandPalette } from './components/CommandPalette';
import { CompactDeck } from './components/CompactDeck';
import { MasteringMeterDock } from './components/MasteringMeterDock';
import {
  ImportAutoEqModal,
  ImportPresetModal,
  SavePresetModal,
  WelcomeGuideModal,
} from './components/Modals';
import { ProEqCanvas } from './components/ProEqCanvas';
import { SpatialControlRack } from './components/SpatialControlRack';
import { SpatialStageRadar } from './components/SpatialStageRadar';
import { StatusFooter } from './components/StatusFooter';
import { type StudioTab, TopTransportBar } from './components/TopTransportBar';
import { useAnimatedPresence } from './components/ui/Controls';
import { useStudioSocket } from './hooks/useStudioSocket';
import { useTheme } from './utils/theme';

const TAB_ORDER: Record<StudioTab, number> = {
  eq: 0,
  spatial: 1,
  studio: 2,
};

const GUIDE_SEEN_KEY = 'xm2-guide-seen';

type ModalKind = 'autoeq' | 'save_preset' | 'import_preset' | 'guide';

function getInitialTab(): StudioTab {
  if (typeof window === 'undefined') return 'eq';
  const t = new URLSearchParams(window.location.search).get('tab');
  if (t === 'spatial' || t === 'studio' || t === 'eq') return t;
  return 'eq';
}

function readGuideSeen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(GUIDE_SEEN_KEY) === '1';
  } catch {
    return true;
  }
}

export function App() {
  const {
    fullState,
    setFullState,
    connected,
    connectionStatus,
    errorMsg,
    dismissError,
    telemetryRef,
    patchDsp,
    postAction,
    refreshState,
  } = useStudioSocket();

  const { themePreference, resolvedTheme, setThemePreference } = useTheme();

  const [activeTab, setActiveTab] = useState<StudioTab>(getInitialTab);
  const [tabDirection, setTabDirection] = useState<'none' | 'left' | 'right'>('none');
  const [focusMode, setFocusMode] = useState(false);
  const [compactMode, setCompactMode] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState(readGuideSeen);

  const [modal, setModal] = useState<ModalKind | null>(null);
  const lastModalRef = useRef<ModalKind | null>(null);
  if (modal) lastModalRef.current = modal;
  const modalPresence = useAnimatedPresence(modal !== null, 150);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const palettePresence = useAnimatedPresence(paletteOpen, 140);

  const [toast, setToast] = useState<string | null>(null);
  const lastToastRef = useRef<string>('');
  if (toast) lastToastRef.current = toast;
  const toastTimerRef = useRef<number | null>(null);
  const toastPresence = useAnimatedPresence(toast !== null, 180);

  const handleTabChange = useCallback((nextTab: StudioTab) => {
    setActiveTab((prev) => {
      if (nextTab === prev) return prev;
      setTabDirection(TAB_ORDER[nextTab] > TAB_ORDER[prev] ? 'right' : 'left');
      return nextTab;
    });
  }, []);

  const dismissGuideForever = useCallback(() => {
    setGuideDismissed(true);
    try {
      window.localStorage.setItem(GUIDE_SEEN_KEY, '1');
    } catch {
      // ignore
    }
  }, []);

  // Global non-intrusive studio keyboard shortcuts: Ctrl+K palette, 1/2/3 ateliers, B A/B Match, F Focus, M Compact
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (modal !== null) return;
        setPaletteOpen((v) => !v);
        return;
      }

      if (modal !== null || paletteOpen) return;
      const target = e.target as HTMLElement | null;
      const isEditing = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );

      if (e.metaKey || e.ctrlKey || e.altKey || isEditing) return;

      if (e.key === '1') {
        setCompactMode(false);
        handleTabChange('eq');
      } else if (e.key === '2') {
        setCompactMode(false);
        handleTabChange('spatial');
      } else if (e.key === '3') {
        setCompactMode(false);
        handleTabChange('studio');
      } else if ((e.key === 'b' || e.key === 'B') && fullState) {
        const nextMode = fullState.dsp.bypass_mode === 'off' ? 'loudness_match' : 'off';
        patchDsp({ bypass_mode: nextMode }, true);
      } else if (e.key === 'f' || e.key === 'F') {
        if (!compactMode) setFocusMode((v) => !v);
      } else if (e.key === 'm' || e.key === 'M') {
        setCompactMode((v) => !v);
      } else if (e.key === '?') {
        setModal('guide');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal, paletteOpen, fullState, compactMode, handleTabChange, patchDsp]);

  const notify = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  };

  const safePostAction = async (
    url: string,
    body?: unknown,
    method: 'POST' | 'DELETE' = 'POST'
  ) => {
    try {
      return await postAction(url, body, method);
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
      return undefined;
    }
  };

  const handleUploadHrir = async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/hrir/upload', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) {
      notify(data.detail || 'Erreur import HRIR');
      return;
    }
    if (data.state) setFullState(data.state);
    notify(`HRIR importé : ${data.imported?.name || file.name}`);
  };

  if (!fullState) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-primary)] gap-3 p-6">
        <Headphones className="h-6 w-6 text-[var(--accent-copper)] animate-pulse" />
        <div className="flex flex-col items-center gap-1 text-center">
          <div className="font-display text-sm font-semibold text-[var(--text-primary)]">
            XM2 Spatial Studio
          </div>
          <div className="font-technical text-[11.5px] text-[var(--text-muted)]">
            {connectionStatus === 'error'
              ? 'Serveur studio inaccessible — vérifiez que le backend est lancé.'
              : 'Initialisation du moteur DSP PipeWire…'}
          </div>
        </div>
        {errorMsg && (
          <div className="flex items-center gap-2 rounded-lg bg-[var(--accent-crimson-soft)] border border-[var(--accent-crimson-border)] px-3 py-1.5 text-xs text-[var(--accent-crimson)]">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void refreshState()}
              className="font-semibold underline cursor-pointer"
            >
              Réessayer
            </button>
          </div>
        )}
      </div>
    );
  }

  const { dsp, hardware, autoeq_profiles, hrir_profiles, presets } = fullState;
  const viewAnimClass =
    tabDirection === 'right'
      ? 'animate-view-right'
      : tabDirection === 'left'
      ? 'animate-view-left'
      : 'animate-view-in';

  const renderedModal = modal ?? lastModalRef.current;

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden">
      <TopTransportBar
        activeTab={activeTab}
        onChangeTab={(tab) => {
          setCompactMode(false);
          handleTabChange(tab);
        }}
        dsp={dsp}
        hardware={hardware}
        presets={presets}
        connected={connected}
        connectionStatus={connectionStatus}
        errorMsg={errorMsg}
        onDismissError={dismissError}
        onRetryConnection={() => void refreshState()}
        onPatchDsp={patchDsp}
        onPostAction={safePostAction}
        onOpenSavePreset={() => setModal('save_preset')}
        onOpenImportPreset={() => setModal('import_preset')}
        themePreference={themePreference}
        onChangeTheme={setThemePreference}
        focusMode={focusMode}
        onToggleFocusMode={() => setFocusMode((v) => !v)}
        compactMode={compactMode}
        onToggleCompactMode={() => setCompactMode((v) => !v)}
        onOpenGuide={() => setModal('guide')}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        showGuideBanner={!guideDismissed}
        onDismissGuideBanner={dismissGuideForever}
      />

      {/* Main Focused Atelier Area */}
      <main
        className={`flex-1 min-h-0 flex flex-col overflow-y-auto lg:overflow-hidden ${
          focusMode ? 'px-2.5 py-2' : 'px-3 sm:px-4 lg:px-5 py-3 lg:py-4'
        }`}
      >
        {compactMode ? (
          <CompactDeck
            dsp={dsp}
            hardware={hardware}
            presets={presets}
            autoeqProfiles={autoeq_profiles}
            connected={connected}
            onPatchDsp={patchDsp}
            onPostAction={safePostAction}
            onExitCompact={() => setCompactMode(false)}
          />
        ) : (
          <>
            {focusMode && activeTab !== 'eq' && (
              <div className="mb-2 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setFocusMode(false)}
                  className="btn-tactile inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Minimize2 className="h-3 w-3" />
                  <span>Quitter Focus (F)</span>
                </button>
              </div>
            )}

            {activeTab === 'eq' && (
              <div key="tab-eq" className={`flex-1 min-h-0 flex flex-col ${viewAnimClass}`}>
                <ProEqCanvas
                  dsp={dsp}
                  presets={presets}
                  autoeqProfiles={autoeq_profiles}
                  telemetryRef={telemetryRef}
                  resolvedTheme={resolvedTheme}
                  focusMode={focusMode}
                  onToggleFocusMode={() => setFocusMode((v) => !v)}
                  onPatchDsp={patchDsp}
                  onPostAction={safePostAction}
                  onOpenImportAutoEq={() => setModal('autoeq')}
                />
              </div>
            )}

            {activeTab === 'spatial' && (
              <div
                key="tab-spatial"
                className={`flex-1 min-h-0 grid grid-cols-12 gap-3 lg:gap-4 ${viewAnimClass}`}
              >
                <div
                  className={`${
                    focusMode ? 'col-span-12' : 'col-span-12 lg:col-span-7'
                  } flex flex-col min-h-[340px] lg:min-h-0`}
                >
                  <SpatialStageRadar
                    dsp={dsp}
                    hrirProfiles={hrir_profiles}
                    telemetryRef={telemetryRef}
                    resolvedTheme={resolvedTheme}
                    onPatchDsp={patchDsp}
                  />
                </div>
                {!focusMode && (
                  <div className="col-span-12 lg:col-span-5 flex flex-col min-h-0">
                    <SpatialControlRack
                      dsp={dsp}
                      hrirProfiles={hrir_profiles}
                      telemetryRef={telemetryRef}
                      onPatchDsp={patchDsp}
                      onUploadHrir={handleUploadHrir}
                    />
                  </div>
                )}
              </div>
            )}

            {activeTab === 'studio' && (
              <div
                key="tab-studio"
                className={`flex-1 min-h-0 grid grid-cols-12 gap-3 lg:gap-4 ${viewAnimClass}`}
              >
                <div
                  className={`${
                    focusMode ? 'col-span-12' : 'col-span-12 lg:col-span-7'
                  } flex flex-col min-h-[340px] lg:min-h-0`}
                >
                  <MasteringMeterDock
                    dsp={dsp}
                    telemetryRef={telemetryRef}
                    resolvedTheme={resolvedTheme}
                    onPatchDsp={patchDsp}
                    onPostAction={safePostAction}
                    onNavigateTab={handleTabChange}
                  />
                </div>
                {!focusMode && (
                  <div className="col-span-12 lg:col-span-5 flex flex-col min-h-0">
                    <ActiveStreamsPanel
                      streams={hardware.active_streams}
                      dsp={dsp}
                      hardware={hardware}
                      onPatchDsp={patchDsp}
                      onPostAction={safePostAction}
                    />
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      <StatusFooter
        dsp={dsp}
        hardware={hardware}
        connected={connected}
        autoeqProfiles={autoeq_profiles}
        telemetryRef={telemetryRef}
        resolvedTheme={resolvedTheme}
        onToggleEco={() => {
          const next = !dsp.telemetry_enabled;
          patchDsp({ telemetry_enabled: next }, true);
          void safePostAction('/api/telemetry', { enabled: next });
        }}
      />

      {toastPresence.rendered && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-12 left-1/2 z-50 rounded-lg bg-[var(--bg-ink)] px-3.5 py-2 text-xs font-medium text-[var(--text-on-ink)] shadow-lg ${
            toastPresence.closing ? 'animate-toast-out' : 'animate-toast-in'
          }`}
        >
          {toast ?? lastToastRef.current}
        </div>
      )}

      {modalPresence.rendered && renderedModal === 'autoeq' && (
        <ImportAutoEqModal
          closing={modalPresence.closing}
          onClose={() => setModal(null)}
          onSubmit={async (name, rawText) => {
            await postAction('/api/autoeq/import', { name, raw_text: rawText });
            notify(`Profil AutoEq « ${name} » importé et activé`);
          }}
        />
      )}

      {modalPresence.rendered && renderedModal === 'save_preset' && (
        <SavePresetModal
          closing={modalPresence.closing}
          onClose={() => setModal(null)}
          onSave={async (name, description) => {
            await postAction('/api/preset/save', { name, description });
            notify(`Profil « ${name} » enregistré`);
          }}
        />
      )}

      {modalPresence.rendered && renderedModal === 'import_preset' && (
        <ImportPresetModal
          closing={modalPresence.closing}
          onClose={() => setModal(null)}
          onImport={async (rawJson) => {
            await postAction('/api/preset/import', { raw_json: rawJson });
            notify('Profil JSON importé');
          }}
        />
      )}

      {modalPresence.rendered && renderedModal === 'guide' && (
        <WelcomeGuideModal
          closing={modalPresence.closing}
          onClose={() => setModal(null)}
          onDismissForever={dismissGuideForever}
        />
      )}

      {palettePresence.rendered && (
        <CommandPalette
          closing={palettePresence.closing}
          onClose={() => setPaletteOpen(false)}
          activeTab={activeTab}
          dsp={dsp}
          presets={presets}
          themePreference={themePreference}
          focusMode={focusMode}
          compactMode={compactMode}
          onChangeTab={(tab) => {
            setCompactMode(false);
            handleTabChange(tab);
          }}
          onChangeTheme={setThemePreference}
          onToggleFocus={() => {
            if (!compactMode) setFocusMode((v) => !v);
          }}
          onToggleCompact={() => setCompactMode((v) => !v)}
          onPatchDsp={patchDsp}
          onPostAction={safePostAction}
          onOpenModal={(kind) => setModal(kind)}
        />
      )}
    </div>
  );
}

export default App;
