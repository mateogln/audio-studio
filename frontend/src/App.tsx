import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Headphones } from 'lucide-react';
import { ActiveStreamsPanel } from './components/ActiveStreamsPanel';
import { MasteringMeterDock } from './components/MasteringMeterDock';
import { ImportAutoEqModal, ImportPresetModal, SavePresetModal } from './components/Modals';
import { ProEqCanvas } from './components/ProEqCanvas';
import { SpatialControlRack } from './components/SpatialControlRack';
import { SpatialStageRadar } from './components/SpatialStageRadar';
import { StatusFooter } from './components/StatusFooter';
import { type StudioTab, TopTransportBar } from './components/TopTransportBar';
import { useAnimatedPresence } from './components/ui/Controls';
import { useStudioSocket } from './hooks/useStudioSocket';

const TAB_ORDER: Record<StudioTab, number> = {
  eq: 0,
  spatial: 1,
  studio: 2,
};

type ModalKind = 'autoeq' | 'save_preset' | 'import_preset';

function getInitialTab(): StudioTab {
  if (typeof window === 'undefined') return 'eq';
  const t = new URLSearchParams(window.location.search).get('tab');
  if (t === 'spatial' || t === 'studio' || t === 'eq') return t;
  return 'eq';
}

export function App() {
  const { fullState, setFullState, connected, errorMsg, telemetryRef, patchDsp, postAction } =
    useStudioSocket();

  const [activeTab, setActiveTab] = useState<StudioTab>(getInitialTab);
  const [tabDirection, setTabDirection] = useState<'none' | 'left' | 'right'>('none');

  const [modal, setModal] = useState<ModalKind | null>(null);
  const lastModalRef = useRef<ModalKind | null>(null);
  if (modal) lastModalRef.current = modal;
  const modalPresence = useAnimatedPresence(modal !== null, 150);

  const [toast, setToast] = useState<string | null>(null);
  const lastToastRef = useRef<string>('');
  if (toast) lastToastRef.current = toast;
  const toastTimerRef = useRef<number | null>(null);
  const toastPresence = useAnimatedPresence(toast !== null, 180);

  const handleTabChange = useCallback(
    (nextTab: StudioTab) => {
      setActiveTab((prev) => {
        if (nextTab === prev) return prev;
        setTabDirection(TAB_ORDER[nextTab] > TAB_ORDER[prev] ? 'right' : 'left');
        return nextTab;
      });
    },
    []
  );

  // Global non-intrusive pro-audio keyboard shortcuts: 1/2/3 ateliers, B for instant blind A/B
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (modal !== null || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === '1') {
        handleTabChange('eq');
      } else if (e.key === '2') {
        handleTabChange('spatial');
      } else if (e.key === '3') {
        handleTabChange('studio');
      } else if ((e.key === 'b' || e.key === 'B') && fullState) {
        const nextMode = fullState.dsp.bypass_mode === 'off' ? 'loudness_match' : 'off';
        patchDsp({ bypass_mode: nextMode }, true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal, fullState, handleTabChange, patchDsp]);

  const notify = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  };

  const safePostAction = async (url: string, body?: unknown) => {
    try {
      return await postAction(url, body);
    } catch (e) {
      notify(String(e));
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
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-[#F5F4F0] text-[#15171A] gap-3">
        <Headphones className="h-5 w-5 text-[#C2591A] animate-pulse" />
        <div className="flex flex-col items-center gap-0.5">
          <div className="font-display text-sm font-semibold text-[#15171A]">XM2 Studio</div>
          <div className="font-technical text-[11px] text-[#8E929B]">Initialisation PipeWire…</div>
        </div>
        {errorMsg && (
          <div className="rounded-md bg-[#FDF2F2] border border-[#B83232]/25 px-3 py-1 text-xs text-[#A62828]">
            {errorMsg}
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
    <div className="h-screen w-screen flex flex-col bg-[#F5F4F0] text-[#15171A] overflow-hidden">
      <TopTransportBar
        activeTab={activeTab}
        onChangeTab={handleTabChange}
        dsp={dsp}
        hardware={hardware}
        presets={presets}
        connected={connected}
        onPatchDsp={patchDsp}
        onPostAction={safePostAction}
        onOpenSavePreset={() => setModal('save_preset')}
        onOpenImportPreset={() => setModal('import_preset')}
      />

      {/* Main Focused Atelier Area with Directional Spatial Continuity */}
      <main className="flex-1 min-h-0 px-5 py-4 flex flex-col">
        {activeTab === 'eq' && (
          <div key="tab-eq" className={`flex-1 min-h-0 flex flex-col ${viewAnimClass}`}>
            <ProEqCanvas
              dsp={dsp}
              presets={presets}
              autoeqProfiles={autoeq_profiles}
              telemetryRef={telemetryRef}
              onPatchDsp={patchDsp}
              onPostAction={safePostAction}
              onOpenImportAutoEq={() => setModal('autoeq')}
            />
          </div>
        )}

        {activeTab === 'spatial' && (
          <div
            key="tab-spatial"
            className={`flex-1 min-h-0 grid grid-cols-12 gap-4 ${viewAnimClass}`}
          >
            <div className="col-span-12 lg:col-span-7 flex flex-col min-h-0">
              <SpatialStageRadar
                dsp={dsp}
                telemetryRef={telemetryRef}
                onPatchDsp={patchDsp}
              />
            </div>
            <div className="col-span-12 lg:col-span-5 flex flex-col min-h-0">
              <SpatialControlRack
                dsp={dsp}
                hrirProfiles={hrir_profiles}
                telemetryRef={telemetryRef}
                onPatchDsp={patchDsp}
                onUploadHrir={handleUploadHrir}
              />
            </div>
          </div>
        )}

        {activeTab === 'studio' && (
          <div
            key="tab-studio"
            className={`flex-1 min-h-0 grid grid-cols-12 gap-4 ${viewAnimClass}`}
          >
            <div className="col-span-12 lg:col-span-7 flex flex-col min-h-0">
              <MasteringMeterDock
                dsp={dsp}
                telemetryRef={telemetryRef}
                onPatchDsp={patchDsp}
              />
            </div>
            <div className="col-span-12 lg:col-span-5 flex flex-col min-h-0">
              <ActiveStreamsPanel
                streams={hardware.active_streams}
                dsp={dsp}
                hardware={hardware}
                onPatchDsp={patchDsp}
                onPostAction={safePostAction}
              />
            </div>
          </div>
        )}
      </main>

      <StatusFooter
        dsp={dsp}
        autoeqProfiles={autoeq_profiles}
        telemetryRef={telemetryRef}
        onToggleEco={() => {
          const next = !dsp.telemetry_enabled;
          patchDsp({ telemetry_enabled: next }, true);
          void safePostAction('/api/telemetry', { enabled: next });
        }}
      />

      {toastPresence.rendered && (
        <div
          className={`fixed bottom-12 left-1/2 z-50 rounded-lg bg-[#181A1F] px-3.5 py-2 text-xs font-medium text-white shadow-lg ${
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
    </div>
  );
}

export default App;
