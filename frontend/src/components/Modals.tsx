import React, { useEffect, useId, useRef, useState } from 'react';
import { Headphones, Layers, ShieldCheck, Sliders, Speaker, X } from 'lucide-react';

interface ModalProps {
  title: string;
  onClose: () => void;
  closing?: boolean;
  maxWidthClass?: string;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const ModalFrame: React.FC<ModalProps> = ({
  title,
  closing = false,
  onClose,
  maxWidthClass = 'max-w-lg',
  children,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const dlg = dialogRef.current;
    if (dlg) {
      const focusables = dlg.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      // Prefer focusing the first interactive body control or fallback to close button
      const bodyFocusables = Array.from(focusables).filter(
        (el) => !el.dataset.modalClose
      );
      (bodyFocusables[0] || focusables[0])?.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, []);

  return (
    <div
      style={{ backgroundColor: 'var(--overlay-backdrop)' }}
      className={`fixed inset-0 z-50 flex items-center justify-center backdrop-blur-[3px] p-4 ${
        closing ? 'animate-backdrop-out pointer-events-none' : 'animate-backdrop-in'
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`studio-popover w-full ${maxWidthClass} rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)] ${
          closing ? 'animate-modal-out' : 'animate-modal-in'
        }`}
      >
        <div className="px-5 py-3.5 flex items-center justify-between gap-3 bg-[var(--bg-elevated)]">
          <h3 id={titleId} className="font-display text-[15px] font-semibold text-[var(--text-primary)]">
            {title}
          </h3>
          <button
            type="button"
            data-modal-close="true"
            aria-label="Fermer la fenêtre"
            onClick={onClose}
            className="btn-tactile flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 bg-[var(--bg-elevated)] max-h-[82vh] overflow-y-auto">{children}</div>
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
          <span className="font-medium text-[var(--text-secondary)]">Nom du profil</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] focus:bg-[var(--bg-elevated)] transition-colors"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-medium text-[var(--text-secondary)]">Fichier ParametricEQ.txt</span>
          <input
            type="file"
            accept=".txt"
            onChange={handleFile}
            className="text-xs text-[var(--text-secondary)] file:mr-3 file:rounded-md file:border file:border-[var(--border-subtle)] file:bg-[var(--bg-surface)] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[var(--text-primary)] hover:file:bg-[var(--bg-well)] file:cursor-pointer file:transition-colors"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-medium text-[var(--text-secondary)]">Ou coller les filtres EqualizerAPO</span>
          <textarea
            rows={6}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={`Preamp: -6.2 dB\nFilter 1: ON LSC Fc 105 Hz Gain -2.8 dB Q 0.70\nFilter 2: ON PK Fc 165 Hz Gain -5.2 dB Q 0.68`}
            className="font-technical rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] focus:bg-[var(--bg-elevated)] transition-colors"
          />
        </label>

        {err && (
          <div
            role="alert"
            className="animate-view-in rounded-lg bg-[var(--accent-crimson-soft)] border border-[var(--accent-crimson-border)] px-3 py-2 text-[var(--accent-crimson)]"
          >
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="btn-tactile rounded-lg px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy || !rawText.trim()}
            className="btn-primary-motion rounded-lg bg-[var(--accent-copper)] px-4 py-1.5 text-xs font-semibold text-[var(--text-on-copper)] hover:bg-[var(--accent-copper-hover)] disabled:opacity-40 cursor-pointer"
          >
            {busy ? 'Importation…' : 'Importer et appliquer'}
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
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <ModalFrame title="Enregistrer le profil" closing={closing} onClose={onClose}>
      <div className="flex flex-col gap-3.5 text-xs">
        <label className="flex flex-col gap-1.5">
          <span className="font-medium text-[var(--text-secondary)]">Nom</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] focus:bg-[var(--bg-elevated)] transition-colors"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-medium text-[var(--text-secondary)]">Notes (optionnel)</span>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ex : Film soir Bluetooth LDAC + KEMAR"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] focus:bg-[var(--bg-elevated)] transition-colors"
          />
        </label>

        {err && (
          <div
            role="alert"
            className="animate-view-in rounded-lg bg-[var(--accent-crimson-soft)] border border-[var(--accent-crimson-border)] px-3 py-2 text-[var(--accent-crimson)]"
          >
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="btn-tactile rounded-lg px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await onSave(name, description);
                onClose();
              } catch (e) {
                setErr(String(e));
              } finally {
                setBusy(false);
              }
            }}
            className="btn-primary-motion rounded-lg bg-[var(--bg-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--text-on-ink)] hover:bg-[var(--bg-ink-hover)] disabled:opacity-40 cursor-pointer"
          >
            {busy ? 'Enregistrement…' : 'Enregistrer'}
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
  const [busy, setBusy] = useState(false);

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
          aria-label="Sélectionner un fichier JSON de profil"
          onChange={handleFile}
          className="text-xs text-[var(--text-secondary)] file:mr-3 file:rounded-md file:border file:border-[var(--border-subtle)] file:bg-[var(--bg-surface)] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-[var(--text-primary)] hover:file:bg-[var(--bg-well)] file:cursor-pointer file:transition-colors"
        />

        <textarea
          rows={6}
          aria-label="Contenu JSON du profil"
          value={rawJson}
          onChange={(e) => setRawJson(e.target.value)}
          placeholder='{"name": "...", "params": { ... }}'
          className="font-technical rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)] focus:bg-[var(--bg-elevated)] transition-colors"
        />

        {err && (
          <div
            role="alert"
            className="animate-view-in rounded-lg bg-[var(--accent-crimson-soft)] border border-[var(--accent-crimson-border)] px-3 py-2 text-[var(--accent-crimson)]"
          >
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="btn-tactile rounded-lg px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={busy || !rawJson.trim()}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await onImport(rawJson);
                onClose();
              } catch (e) {
                setErr(String(e));
              } finally {
                setBusy(false);
              }
            }}
            className="btn-primary-motion rounded-lg bg-[var(--bg-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--text-on-ink)] hover:bg-[var(--bg-ink-hover)] disabled:opacity-40 cursor-pointer"
          >
            {busy ? 'Importation…' : 'Importer'}
          </button>
        </div>
      </div>
    </ModalFrame>
  );
};

export const WelcomeGuideModal: React.FC<{
  closing?: boolean;
  onClose: () => void;
  onDismissForever: () => void;
}> = ({ closing, onClose, onDismissForever }) => {
  const items = [
    {
      icon: Speaker,
      title: '1. Périphérique de sortie',
      desc: 'Choisissez votre sortie (Bluetooth LDAC, Jack ANC/Passif ou DAC USB) et ajustez le volume matériel en haut à droite.',
    },
    {
      icon: Headphones,
      title: '2. Calibration AutoEq',
      desc: 'Sélectionnez ou importez la correction fréquentielle de votre casque dans l’atelier Égaliseur et dosez son intensité.',
    },
    {
      icon: Layers,
      title: '3. Profil d’écoute',
      desc: 'La bibliothèque en haut à gauche bascule instantanément EQ, moteur binaural, salle et limiteur selon votre usage.',
    },
    {
      icon: ShieldCheck,
      title: '4. Comparaison A/B Match',
      desc: 'La touche B compare le signal traité au signal brut à volume perçu identique, sans biais de niveau sonore.',
    },
    {
      icon: Sliders,
      title: '5. Trois ateliers & raccourcis',
      desc: 'Touches 1, 2, 3 pour changer d’atelier, F pour le mode Focus, M pour la vue compacte, Ctrl+K pour la palette rapide.',
    },
  ];

  return (
    <ModalFrame
      title="Prise en main rapide — XM2 Spatial Studio"
      closing={closing}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <div className="flex flex-col gap-3">
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          Ce guide synthétique reste accessible à tout moment via le menu d’affichage ou la palette de commandes (<kbd className="font-technical rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px]">Ctrl+K</kbd>).
        </p>

        <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {items.map((it) => {
            const Icon = it.icon;
            return (
              <div key={it.title} className="flex items-start gap-3 p-3">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--accent-copper-soft)] text-[var(--accent-copper-text)]">
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)]">{it.title}</div>
                  <p className="text-[11.5px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                    {it.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              onDismissForever();
              onClose();
            }}
            className="btn-tactile rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            Ne plus proposer
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary-motion rounded-lg bg-[var(--bg-ink)] px-4 py-1.5 text-xs font-semibold text-[var(--text-on-ink)] hover:bg-[var(--bg-ink-hover)] cursor-pointer"
          >
            Compris
          </button>
        </div>
      </div>
    </ModalFrame>
  );
};
