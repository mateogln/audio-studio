<p align="center">
  <img src="assets/xm2-spatial-studio.svg" alt="XM2 Spatial Studio Logo" width="96" height="96" />
</p>

<h1 align="center">XM2 Spatial Studio</h1>

<p align="center">
  <strong>Studio de mastering, d'égalisation 64 bits et de spatialisation binaurale 7.1 temps réel pour Linux / PipeWire</strong><br/>
  Conçu sur mesure pour le <strong>Sony WH-1000XM2</strong> (Bluetooth LDAC &amp; Filaire ANC / Passif) et compatible avec tout casque via AutoEq &amp; SOFA / HRIR.
</p>

<p align="center">
  <a href="https://github.com/mateogln/audio-studio/releases/latest"><img src="https://img.shields.io/github/v/release/mateogln/audio-studio?style=flat-square&amp;color=2B303A&amp;label=Release" alt="GitHub Release" /></a>
  <img src="https://img.shields.io/badge/DSP-C11%2064--bit%20LADSPA-181A1F?style=flat-square" alt="DSP C11" />
  <img src="https://img.shields.io/badge/Audio-PipeWire%207.1-C2591A?style=flat-square" alt="PipeWire 7.1" />
  <img src="https://img.shields.io/badge/Backend-FastAPI%20%2B%20WebSocket-2B7A52?style=flat-square" alt="FastAPI" />
  <img src="https://img.shields.io/badge/Frontend-React%2019%20%2B%20Tailwind%20v4-5C6069?style=flat-square" alt="React 19" />
</p>

---

## Trailer de lancement

<p align="center">
  <a href="https://github.com/mateogln/audio-studio/releases/tag/v1.0.0">
    <img src="docs/media/launch-trailer-cover.png" alt="XM2 Spatial Studio — Trailer de lancement (56 s)" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/mateogln/audio-studio/releases/download/v1.0.0/XM2-Spatial-Studio-Launch-Trailer-V2.mp4"><strong>Trailer Master 1440p (56 s)</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/mateogln/audio-studio/releases/download/v1.0.0/XM2-Spatial-Studio-Launch-Trailer-V2-1080p.mp4">Full HD 1080p (56 s)</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/mateogln/audio-studio/releases/download/v1.0.0/XM2-Spatial-Studio-Teaser-15s.mp4">Teaser 15 s (1440p)</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/mateogln/audio-studio/releases/tag/v1.0.0">Release v1.0.0</a>
  <br/>
  <sub><em>Démonstration — données audio simulées · Vidéos hébergées dans les GitHub Releases afin de préserver la légèreté du dépôt.</em></sub>
</p>

---

## Aperçu de l'interface

L'interface s'inspire de l'instrumentation acoustique de précision (thèmes **Studio Ivory** clair, **Studio Graphite** sombre et suivi **Système** sans dépendance de police distante) et s'articule en **trois ateliers focalisés**, complétés par un **Mode Focus** (`F`), une **Vue Compacte** (`M`), une **Palette de commandes** (`Ctrl+K`) et des **explications acoustiques contextuelles (`?`)**.

### 1. Égaliseur paramétrique 12 bandes, AutoEq & FFT Mastering
> Courbe résultante cuivre mat, spectre FFT temps réel avec pente psychoacoustique `+4.5 dB/oct` (lissage spatial dans les graves, rendu spline lissé, enveloppe *Peak Hold*), **6 couches activables indépendamment** (`Totale`, `AutoEq`, `Manuel`, `Bande`, `FFT`, `Crêtes`), **échelles dynamiques** (`±3`, `±6`, `±12`, `±24 dB`), **inspecteur contextuel flottant**, **tableau complet des bandes**, **mémoires EQ locales A/B** et historique **Undo/Redo** (`Ctrl+Z`).

![Égaliseur paramétrique et spectre FFT — Studio Ivory](docs/screenshots/01-equalizer.png)

![Égaliseur paramétrique — thème sombre Studio Graphite](docs/screenshots/04-equalizer-dark.png)

### 2. Spatial Field 7.1, Moteurs Binauraux & Console 8 Canaux
> Visualisation schématique **Spatial Field** avec repères angulaires et cercles de distance calibrés, identités visuelles distinctes pour les 4 moteurs (`Direct 2.0`, `BS2B`, `Param 3D`, `SOFA / HRIR`), balayage 360°, simulation de salle et **console verticale 8 canaux** (`FL`, `FR`, `FC`, `LFE`, `SL`, `SR`, `RL`, `RR`) avec vumètres par canal, faders précis, Mute, Solo et test individuel.

![Spatial Field 7.1 et console 8 canaux](docs/screenshots/02-spatial-3d.png)

### 3. Studio & Flux : Observer — Protéger — Router
> Chaîne de signal C11 en lecture seule, VU-mètres calibrés (`L / R` RMS + Peak + True-Peak Hold et `GR`), mesures observées séparées des valeurs de gain appliquées, Auto-Headroom + compensation `0 LU`, limiteur *brickwall* True-Peak (`dBTP` + relâchement), isotonie Fletcher-Munson (`ISO-226`), **routage sélectif `DSP / Direct` par application** et pilotage PipeWire.

![Mastering, VU-mètres et routage par application](docs/screenshots/03-studio-mastering.png)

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
├── docs/
│   ├── media/                  # Visuel de couverture du trailer de lancement
│   └── screenshots/            # Captures haute résolution des 3 ateliers
├── dsp/                        # Moteur DSP temps réel en C11 + script de compilation GCC
├── frontend/                   # Interface React 19 + TypeScript + Tailwind v4 + Canvas 2D + tests unitaires
├── tests/                      # Suite pytest (ABI FFI DSP C, math biquad/AutoEq, routage, tray SNI)
├── NOTICE_UTILISATION.md       # Guide complet d'utilisation et de calibration acoustique (FR)
└── pyproject.toml
```

---

## Raccourcis &amp; gestes rapides

| Geste / Touche | Action |
| :--- | :--- |
| `Ctrl + K` | Ouvrir / fermer la **palette de commandes rapides** |
| `1` / `2` / `3` | Basculer instantanément entre **Égaliseur**, **Scène 3D** et **Studio &amp; Flux** |
| `B` | Basculer la comparaison **A/B Match** à volume égal (`Actif` ↔ `A/B`) |
| `F` / `M` | Activer / quitter le **Mode Focus** (`F`) ou la **Vue Compacte** (`M`) |
| `?` | Ouvrir le guide rapide de prise en main |
| `Ctrl + Z` / `Ctrl + Shift + Z` *(ou `Ctrl + Y`)* | Annuler / Rétablir une modification dans l'égaliseur |
| `↑` `↓` `←` `→` *(+ `Shift`)* | Ajuster la bande EQ sélectionnée ou les curseurs (pas fins avec `Shift`) |
| `Clic` sur la valeur d'un curseur | Saisir directement une valeur numérique exacte au clavier |
| `Double-clic` sur un curseur *(ou `Suppr`)* | Réinitialiser instantanément la valeur neutre par défaut |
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
# Backend Python & FFI moteur DSP C11
pytest -q

# Tests unitaires frontend (géométrie EQ, historique undo/redo, diff de presets)
cd frontend && pnpm test
```

---

## Documentation détaillée

Consultez le guide complet **[NOTICE_UTILISATION.md](NOTICE_UTILISATION.md)** pour la calibration pas à pas du Sony WH-1000XM2, l'explication acoustique des 4 moteurs binauraux, des 7 presets intégrés et le dépannage Bluetooth/PipeWire.
