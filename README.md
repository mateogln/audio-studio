<p align="center">
  <img src="assets/xm2-spatial-studio.svg" alt="XM2 Spatial Studio Logo" width="96" height="96" />
</p>

<h1 align="center">XM2 Spatial Studio</h1>

<p align="center">
  <strong>Studio de mastering, d'égalisation 64 bits et de spatialisation binaurale 7.1 temps réel pour Linux / PipeWire</strong><br/>
  Conçu sur mesure pour le <strong>Sony WH-1000XM2</strong> (Bluetooth LDAC &amp; Filaire ANC / Passif) et compatible avec tout casque via AutoEq &amp; SOFA / HRIR.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/DSP-C11%2064--bit%20LADSPA-181A1F?style=flat-square" alt="DSP C11" />
  <img src="https://img.shields.io/badge/Audio-PipeWire%207.1-C2591A?style=flat-square" alt="PipeWire 7.1" />
  <img src="https://img.shields.io/badge/Backend-FastAPI%20%2B%20WebSocket-2B7A52?style=flat-square" alt="FastAPI" />
  <img src="https://img.shields.io/badge/Frontend-React%2019%20%2B%20Tailwind%20v4-5C6069?style=flat-square" alt="React 19" />
</p>

---

## Aperçu de l'interface

L'interface adopte une esthétique claire et matérielle inspirée de l'instrumentation acoustique (Braun / Bang &amp; Olufsen / Linear) et s'articule en **trois ateliers focalisés**, avec bascules optimistes sans latence et analyseur temps réel à 60 ips.

### 1. Égaliseur paramétrique 12 bandes, AutoEq &amp; FFT Mastering
> Courbe résultante cuivre mat, spectre FFT temps réel avec pente psychoacoustique `+4.5 dB/oct` (dé-crénelage dans les graves, rendu spline Bézier, enveloppe de crêtes *Peak Hold*), réticule fréquentiel avec note musicale et accès direct en un clic aux profils d'écoute.

![Égaliseur paramétrique et spectre FFT](docs/screenshots/01-equalizer.png)

### 2. Scène Spatiale 7.1 &amp; Moteurs Binauraux
> Radar acoustique 7.1 interactif (test par enceinte Bruit rose / 440 Hz, balayage automatique 360°, mixeur 8 canaux repliable) couplé à 4 moteurs binauraux commutables à chaud sans coupure (`Direct 2.0`, `BS2B`, `Param 3D`, `SOFA / HRIR`), simulateur de réflexions précoces et upmix intelligent `2.0 → 7.1`.

![Scène spatiale 7.1 et moteur binaural](docs/screenshots/02-spatial-3d.png)

### 3. Mastering, VU-Mètres True-Peak &amp; Routage par Application
> VU-mètres `L / R` RMS + Peak + True-Peak Hold et réduction de gain (`GR`), calcul automatique du headroom + compensation de niveau perçu `0 LU`, limiteur *brickwall* True-Peak (`-0.3 dBTP`), isotonie Fletcher-Munson (`ISO-226`) et routage sélectif `DSP / Direct` par application.

![Mastering, VU-mètres et flux audio actifs](docs/screenshots/03-studio-mastering.png)

---

## Fonctionnalités principales

### Moteur DSP temps réel (`C11`, 64-bit `double`)
- **Sink virtuel PipeWire 7.1 hermétique (`xm2_spatial_sink`)** : zéro modification permanente de votre configuration audio ; à la fermeture, le routage matériel d'origine est restauré immédiatement.
- **Égalisation biquad 64 bits sans coupure** : mémoire partagée verrou-libre (`mmap` POSIX double-buffer) avec crossfade interne (`10 ms` sur l'EQ, `20 ms` sur les banques HRIR).
- **4 moteurs de spatialisation binaurale** :
  - `Direct 2.0` : écoute pure avec réglage de largeur stéréo Mid/Side.
  - `BS2B` : crossfeed analogique naturel (courbes *Chu Moy*, *Jan Meier*, *Subtil*).
  - `Param 3D` : modèle physique de tête réglable (largeur, ITD, ombre de tête ILD, distance).
  - `SOFA / HRIR` : convolution binaurale 7.1 (MIT KEMAR DF-Equalized, Studio Nearfield, Cinéma Auditorium, Gaming Competitive) + import `.sofa` (AES69) et HeSuVi `.wav`.
- **Salle &amp; Réflexions précoces** : mix, taille de pièce (`8–45 ms`) et amortissement HF.
- **Upmix intelligent `2.0 → 7.1`** : mode `Auto` qui s'efface automatiquement lorsqu'une source `5.1 / 7.1` native est détectée, avec extraction vocale centrale (`FC`), délai Haas arrière et crossover `LFE`.
- **Mastering &amp; anti-clipping transparent** : Auto-Headroom exact, compensation `0 LU` à volume perçu identique, comparaison **A/B objective (`A/B Match`)**, limiteur True-Peak suréchantillonné 4× et isotonie dynamique `ISO-226` (45–83 Phon).

### Gestion matérielle &amp; confort quotidien
- **Profils AutoEq intégrés &amp; import `.txt`** : WH-1000XM2 Bluetooth Harman 2018, Studio Monitor Neutral (Rtings), Filaire ANC ON (`46 Ω`), Filaire Passif éteint (`16 Ω`), Jabra Elite 5, Flat Reference, plus import `ParametricEQ.txt` et rafraîchissement GitHub.
- **Protection Bluetooth anti-HFP** : détection automatique du basculement mains-libres (`HFP / mSBC 16 kHz`), bannière de restauration **A2DP Hi-Res (LDAC / aptX HD)** en un clic et verrouillage `Lock A2DP`.
- **Mémoire par périphérique** : mémorise automatiquement votre profil et AutoEq pour chaque sortie physique et mode filaire.
- **System Tray natif GNOME/KDE (`StatusNotifierItem`)** &amp; **Mode Éco** : coupez la télémétrie FFT/VU ou réduisez la fenêtre dans le tray pour conserver le DSP actif à consommation minimale.

---

## Architecture technique

```text
Applications (Navigateur, Lecteur Hi-Fi, Jeux, Films 5.1/7.1)
       │
       ▼
PipeWire Virtual 7.1 Sink (xm2_spatial_sink)
       │
       ▼
libxm2_spatial_dsp.so  (C11 LADSPA, 64-bit biquads, HRIR/BS2B, True-Peak limiter)
       ▲  │
       │  │  POSIX mmap lock-free SHM (double-buffered params + HRIR + FFT rings)
       │  ▼
FastAPI + WebSocket Backend (Python 3.12 · PipeWire/BlueZ monitor · GNOME SNI Tray)
       ▲  │
       │  │  REST / WS 60fps telemetry + optimistic state sync
       │  ▼
React 19 + TypeScript + Tailwind CSS v4 + Canvas 2D UI (Chrome --app window)
```

### Structure du projet

```text
audio_studio/
├── assets/                     # Logo vectoriel SVG (xm2-spatial-studio.svg)
├── backend/                    # Serveur FastAPI/WS, pont SHM mmap, PipeWire, BlueZ, presets, AutoEq, HRIR, tray SNI
├── docs/screenshots/           # Captures haute résolution des 3 ateliers
├── dsp/                        # Moteur DSP temps réel en C11 + script de compilation GCC
├── frontend/                   # Interface React 19 + TypeScript + Tailwind v4 + Canvas 2D
├── tests/                      # Suite pytest (ABI FFI DSP C, math biquad/AutoEq, routage, tray SNI)
├── NOTICE_UTILISATION.md       # Guide complet d'utilisation et de calibration acoustique (FR)
└── pyproject.toml
```

---

## Raccourcis &amp; gestes rapides

| Geste / Touche | Action |
| :--- | :--- |
| `1` / `2` / `3` | Basculer instantanément entre **Égaliseur**, **Scène 3D** et **Studio &amp; Flux** |
| `B` | Basculer la comparaison **A/B** à volume égal (`Actif` ↔ `A/B Match`) |
| `↑` `↓` `←` `→` *(+ `Shift`)* | Ajuster le gain et la fréquence de la bande EQ sélectionnée au clavier |
| `Double-clic` sur un slider | Réinitialiser instantanément la valeur neutre par défaut |
| `Double-clic` sur le graphe EQ | Créer une bande (dans le vide) ou remettre un point à `0.0 dB` |
| `Molette` ou `Shift + glisser` | Ajuster le facteur `Q` de la bande sélectionnée |
| `Alt + clic` sur un nœud EQ | Remettre immédiatement son gain à `0.0 dB` |
| `Clic` sur les VU-mètres | Réinitialiser les crêtes mémorisées (*Peak Hold*) |

---

## Installation &amp; exécution

### Prérequis système (Linux / PipeWire)
- **PipeWire** + `pipewire-pulse` (`pactl`, `pw-cli`, `pw-metadata`) et **GCC** (pour compiler le plugin C11).
- **Python 3.11+**, **Node.js 20+** (`pnpm`), et **Google Chrome / Chromium** (pour le mode fenêtre desktop `--app`).
- Optionnel : `libbs2b` (détecté dynamiquement), `PyGObject` (`gi`) pour l'icône System Tray GNOME/KDE.

### 1. Compiler le moteur DSP C11

```bash
./dsp/build_dsp.sh
```

### 2. Installer et compiler le frontend

```bash
cd frontend
pnpm install
pnpm build
cd ..
```

### 3. Installer les dépendances Python et lancer l'application

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install fastapi uvicorn websockets numpy scipy pydantic python-multipart pytest

# Lancer l'application desktop (fenêtre dédiée + System Tray)
python -m backend.desktop_app

# Ou en mode headless (DSP + interface accessible sur http://127.0.0.1:18420)
python -m backend.desktop_app --headless
```

### 4. Lancer la suite de tests

```bash
pytest -q
```

---

## Documentation détaillée

Consultez le guide complet **[NOTICE_UTILISATION.md](NOTICE_UTILISATION.md)** pour la calibration pas à pas du Sony WH-1000XM2, l'explication acoustique des 4 moteurs binauraux, des 7 presets intégrés et le dépannage Bluetooth/PipeWire.
