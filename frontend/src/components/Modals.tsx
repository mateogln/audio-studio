import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  title: string;
  onClose: () => void;
  closing?: boolean;
  children: React.ReactNode;
}

const ModalFrame: React.FC<ModalProps> = ({ title, closing = false, onClose, children }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-[#15171A]/20 backdrop-blur-[3px] p-4 ${
        closing ? 'animate-backdrop-out pointer-events-none' : 'animate-backdrop-in'
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`studio-popover w-full max-w-lg rounded-xl overflow-hidden divide-y divide-black/7 ${
          closing ? 'animate-modal-out' : 'animate-modal-in'
        }`}
      >
        <div className="px-5 py-3.5 flex items-center justify-between gap-3 bg-white">
          <h3 className="font-display text-sm font-semibold text-[#15171A]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="btn-tactile flex h-7 w-7 items-center justify-center rounded-lg text-[#8E929B] hover:bg-[#F5F4F0] hover:text-[#15171A] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 bg-white">{children}</div>
      </div>
    </div>
  );
};

export const ImportAutoEqModal: React.FC<{
  closing?: boolean;
  onClose: () => void;
  onSubmit: (name: string, rawText: string) => Promise<void>;
}> = ({ closing, onClose, onSubmit }) => {
  const [name, setName] = useState('Mon Casque Custom');
  const [rawText, setRawText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setName(f.name.replace(/\.txt$/i, '').replace(/[_-]+/g, ' '));
    setRawText(await f.text());
  };

  const handleConfirm = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onSubmit(name, rawText);
      onClose();
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame title="Importer un profil AutoEq (.txt)" closing={closing} onClose={onClose}>
      <div className="flex flex-col gap-3.5 text-xs">
        <label className="flex flex-col gap-1.5">
          <span className="font-medium text-[#5C6069]">Nom du profil</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-black/12 bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#15171A] outline-none focus:border-black/35 focus:bg-white transition-colors"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-medium text-[#5C6069]">Fichier ParametricEQ.txt</span>
          <input
            type="file"
            accept=".txt"
            onChange={handleFile}
            className="text-xs text-[#7B7F88] file:mr-3 file:rounded-md file:border file:border-black/10 file:bg-[#FAF9F6] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[#15171A] hover:file:bg-[#EFECE5] file:cursor-pointer file:transition-colors"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-medium text-[#5C6069]">Ou coller les filtres EqualizerAPO</span>
          <textarea
            rows={6}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`Preamp: -6.2 dB\nFilter 1: ON LSC Fc 105 Hz Gain -2.8 dB Q 0.70\nFilter 2: ON PK Fc 165 Hz Gain -5.2 dB Q 0.68`}
            className="font-technical rounded-lg border border-black/12 bg-[#FAF9F6] p-3 text-[11px] text-[#15171A] outline-none focus:border-black/35 focus:bg-white transition-colors"
          />
        </label>

        {err && (
          <div className="animate-view-in rounded-lg bg-[#FDF2F2] border border-[#B83232]/25 px-3 py-2 text-[#A62828]">
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="btn-tactile rounded-lg px-3.5 py-1.5 text-xs font-medium text-[#5C6069] hover:bg-[#F5F4F0] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy || !rawText.trim()}
            className="btn-primary-motion rounded-lg bg-[#C2591A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#A84A12] disabled:opacity-40 cursor-pointer"
          >
            {busy ? 'Importation...' : 'Importer et appliquer'}
          </button>
        </div>
      </div>
    </ModalFrame>
  );
};

export const SavePresetModal: React.FC<{
  closing?: boolean;
  onClose: () => void;
  onSave: (name: string, description: string) => Promise<void>;
}> = ({ closing, onClose, onSave }) => {
  const [name, setName] = useState('Mon Preset Studio');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <ModalFrame title="Enregistrer le profil" closing={closing} onClose={onClose}>
      <div className="flex flex-col gap-3.5 text-xs">
        <label className="flex flex-col gap-1.5">
          <span className="font-medium text-[#5C6069]">Nom</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-black/12 bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#15171A] outline-none focus:border-black/35 focus:bg-white transition-colors"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-medium text-[#5C6069]">Notes (optionnel)</span>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ex : Film soir Bluetooth LDAC + KEMAR"
            className="rounded-lg border border-black/12 bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#15171A] outline-none focus:border-black/35 focus:bg-white transition-colors"
          />
        </label>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="btn-tactile rounded-lg px-3.5 py-1.5 text-xs font-medium text-[#5C6069] hover:bg-[#F5F4F0] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await onSave(name, description);
                onClose();
              } finally {
                setBusy(false);
              }
            }}
            className="btn-primary-motion rounded-lg bg-[#181A1F] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#2C2F36] disabled:opacity-40 cursor-pointer"
          >
            Enregistrer
          </button>
        </div>
      </div>
    </ModalFrame>
  );
};

export const ImportPresetModal: React.FC<{
  closing?: boolean;
  onClose: () => void;
  onImport: (rawJson: string) => Promise<void>;
}> = ({ closing, onClose, onImport }) => {
  const [rawJson, setRawJson] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) setRawJson(await f.text());
  };

  return (
    <ModalFrame title="Importer un profil JSON" closing={closing} onClose={onClose}>
      <div className="flex flex-col gap-3.5 text-xs">
        <input
          type="file"
          accept=".json"
          onChange={handleFile}
          className="text-xs text-[#7B7F88] file:mr-3 file:rounded-md file:border file:border-black/10 file:bg-[#FAF9F6] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[#15171A] hover:file:bg-[#EFECE5] file:cursor-pointer file:transition-colors"
        />

        <textarea
          rows={6}
          value={rawJson}
          onChange={(e) => setRawJson(e.target.value)}
          placeholder='{"name": "...", "params": { ... }}'
          className="font-technical rounded-lg border border-black/12 bg-[#FAF9F6] p-3 text-[11px] text-[#15171A] outline-none focus:border-black/35 focus:bg-white transition-colors"
        />

        {err && (
          <div className="animate-view-in rounded-lg bg-[#FDF2F2] border border-[#B83232]/25 px-3 py-2 text-[#A62828]">
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="btn-tactile rounded-lg px-3.5 py-1.5 text-xs font-medium text-[#5C6069] hover:bg-[#F5F4F0] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={!rawJson.trim()}
            onClick={async () => {
              try {
                await onImport(rawJson);
                onClose();
              } catch (e) {
                setErr(String(e));
              }
            }}
            className="btn-primary-motion rounded-lg bg-[#181A1F] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#2C2F36] disabled:opacity-40 cursor-pointer"
          >
            Importer
          </button>
        </div>
      </div>
    </ModalFrame>
  );
};
