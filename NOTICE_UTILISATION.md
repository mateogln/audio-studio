# Guide d'utilisation et de fonctionnement — XM2 Spatial Studio

> **Votre studio de mastering et de spatialisation binaurale temps réel sur Linux / PipeWire**, taillé sur mesure pour le **Sony WH-1000XM2** (Bluetooth et Filaire Jack 3,5 mm / DAC USB) et ouvert à n'importe quel casque.

---

## Table des matières

1. [Pourquoi XM2 Spatial Studio et ce que ça change à l'oreille](#1-pourquoi-xm2-spatial-studio-et-ce-que-ça-change-à-loreille)
2. [Comment fonctionne la chaîne audio (du lecteur jusqu'au casque)](#2-comment-fonctionne-la-chaîne-audio-du-lecteur-jusquau-casque)
3. [Démarrage, arrière-plan (System Tray) et arrêt propre](#3-démarrage-arrière-plan-system-tray-et-arrêt-propre)
4. [Gestion matérielle : Bluetooth vs Filaire](#4-gestion-matérielle--bluetooth-vs-filaire)
5. [Guide des 7 presets intégrés (et presets personnels)](#5-guide-des-7-presets-intégrés-et-presets-personnels)
6. [Les 4 moteurs de spatialisation binaurale](#6-les-4-moteurs-de-spatialisation-binaurale)
7. [Salle & Réflexions Précoces, Upmix 2.0 → 7.1 et Radar de calibration](#7-salle--réflexions-précoces-upmix-20--71-et-radar-de-calibration)
8. [Correction acoustique AutoEq et Égaliseur Pro-Q](#8-correction-acoustique-autoeq-et-égaliseur-pro-q)
9. [Mastering, comparaison A/B objective et Isotonie Fletcher-Munson](#9-mastering-comparaison-ab-objective-et-isotonie-fletcher-munson)
10. [Routage par application et mode Eco 0 %](#10-routage-par-application-et-mode-eco-0-)
11. [Méthode pratique en 5 étapes pour trouver votre son idéal](#11-méthode-pratique-en-5-étapes-pour-trouver-votre-son-idéal)
12. [FAQ & Dépannage rapide](#12-faq--dépannage-rapide)

---

## 1. Pourquoi XM2 Spatial Studio et ce que ça change à l'oreille

Même si le **Sony WH-1000XM2** offre un confort et une réduction de bruit remarquables, sa signature sonore brute présente trois limites bien connues à l'écoute attentive :

1. **Une bosse chaude dans le bas-médium (autour de 175 Hz)** : elle flatte à la première écoute mais tend à épaissir les voix, empâter les guitares acoustiques et masquer l'attaque des percussions.
2. **Un creux dans la zone de présence (1,5 à 3,5 kHz)** : les timbres vocaux, les cordes et les cymbales semblent un peu en retrait ou « voilés » (phénomène encore plus marqué lorsque vous l'utilisez en filaire éteint, sans son DSP interne Sony).
3. **L'effet « dans la tête » typique du casque** : la musique moderne est mixée pour deux enceintes placées devant vous dans une pièce. Au casque, chaque oreille n'entend que son propre canal, ce qui crée une sensation artificielle dans le centre du crâne et une fatigue auditive sur les longs morceaux.

**Ce qu'apporte XM2 Spatial Studio :**
- **Netteté et séparation des plans** : la courbe de correction libère les voix et nettoie le bas-médium tout en préservant l'impact profond des sous-graves (`Harman Over-Ear 2018`).
- **Scène sonore naturelle hors de la tête** : du crossfeed analogique ultra-subtil pour la musique (`BS2B`) jusqu'au véritable cinéma 7.1 binaural par convolution (`SOFA / HRIR`).
- **Zéro perte de dynamique ni baisse de volume** : le calculateur de niveau maintient automatiquement le volume perçu à l'identique du son d'origine (`0 LU`), protégé par un limiteur transparent `True-Peak` pour éviter toute saturation numérique.

---

## 2. Comment fonctionne la chaîne audio (du lecteur jusqu'au casque)

Lorsque vous lancez l'application, un périphérique virtuel **7.1 canaux (`xm2_spatial_sink`)** apparaît automatiquement dans PipeWire et récupère les flux audio de vos applications sans modifier de manière permanente la configuration système.

À l'intérieur du moteur DSP compilé en **C11 virgule flottante 64 bits (`double`)**, votre son traverse les étages suivants dans cet ordre précis :

```
  Applications (Navigateur, Lecteur Hi-Fi, Jeux, Films 5.1/7.1)
         │
         ▼
  [1] Sink virtuel PipeWire 7.1 (FL, FR, FC, LFE, RL, RR, SL, SR)
         │
         ▼
  [2] Calibration & Mixeur 8 canaux (Gain, Mute, Solo, Générateur Pink / 440 Hz)
         │
         ▼
  [3] Upmix 2.0 → 7.1 intelligent (Auto / Force / Off + Extraction voix FC + LFE)
         │
         ▼
  [4] Moteur Binaural (Direct 2.0 | BS2B Crossfeed | Param 3D | SOFA / HRIR)
         │
         ▼
  [5] Salle & Réflexions Précoces (acoustique de pièce contrôlée)
         │
         ▼
  [6] Égalisation 64-bit : AutoEq Casque + EQ Pro-Q (12 bandes) + Isotonie (Phon)
         │
         ▼
  [7] Headroom Auto + Compensation 0 LU + Limiteur True-Peak (-0.3 dBTP)
         │
         ▼
  Sortie matérielle physique (Sony WH-1000XM2 Bluetooth ou Jack / DAC USB)
```

### Trois garanties techniques conçues pour la fidélité

- **Réglages à chaud sans aucune micro-coupure** : tous les paramètres passent par une mémoire partagée verrou-libre (`mmap`) avec double banque et fondu enchaîné rapide (`crossfade` de `10 ms` sur l'EQ et `20 ms` sur les impulsions HRIR). Vous pouvez changer de preset ou glisser un filtre en pleine écoute sans le moindre craquement.
- **Comparaison honnête à volume égal (`0 LU`)** : un égaliseur qui corrige des bosses abaisse souvent le niveau global pour éviter l'écrêtage, ce qui donne l'illusion fausse que « le son brut est meilleur parce qu'il est plus fort ». Ici, l'étage de mastering recalcule en direct le gain de compensation pour garder exactement la même sensation de volume.
- **Cycle de vie hermétique (« zéro résidu »)** : dès que vous fermez l'application, le sink virtuel PipeWire est détruit instantanément et tous vos lecteurs reviennent sans coupure sur votre carte son ou casque d'origine.

---

## 3. Démarrage, arrière-plan (System Tray) et arrêt propre

### Lancer l'application
- **Via le menu d'applications Linux** : recherchez **XM2 Spatial Studio**.
- **Via le terminal** :
  ```bash
  ~/Documents/xm2_studio.sh
  ```

### Garder le DSP actif en arrière-plan vs Quitter

En haut à droite de la barre de transport, deux boutons ont des rôles très différents :

| Bouton / Action | Effet | Conséquence sur le son |
| :--- | :--- | :--- |
| **Réduire** (icône flèches diagonales) | Ferme la fenêtre graphique et laisse l'application dans le **System Tray** (barre supérieure GNOME). | **Le DSP reste 100 % actif** et consomme le minimum de CPU (interface web coupée). |
| **Croix de la fenêtre (`✕`) ou bouton Quitter (`Power`)** | Arrête complètement le moteur C et le serveur. | **Le DSP s'éteint**, le sink virtuel disparaît et l'audio revient immédiatement sur votre sortie d'origine. |

### Commandes en ligne utiles

```bash
~/Documents/xm2_studio.sh --status    # Affiche la sortie active, le preset, AutoEq et le moteur spatial
~/Documents/xm2_studio.sh --headless  # Démarre le DSP sans ouvrir de fenêtre (mode terminal/daemon)
~/Documents/xm2_studio.sh --stop      # Arrête proprement l'instance en cours et nettoie PipeWire
```

> [!TIP]
> **Menu du System Tray :** un clic sur l'icône **XM2** dans la barre supérieure GNOME permet à tout moment de rouvrir la fenêtre, basculer le **Bypass A/B**, changer de **Preset** en un clic, restaurer le **Bluetooth A2DP Hi-Res** ou **Quitter**.

---

## 4. Gestion matérielle : Bluetooth vs Filaire

La barre supérieure détecte en temps réel les branchements/débranchements (sans polling agressif) et **mémorise automatiquement votre dernier preset** pour chaque couple *(sortie physique + mode ANC)*.

### 🎧 Mode Bluetooth (`BT • WH-1000XM2`)

Quand votre XM2 est appairé :
- **Connecter XM2** : bouton rapide si le casque est allumé à portée mais pas encore connecté.
- **Sélecteur de Codec** : privilégiez **LDAC** (jusqu'à `990 kbps`, idéal pour l'extension dans l'aigu et la scène spatiale), puis **aptX HD / aptX**, ou **SBC-XQ / AAC** si vous constatez des micro-coupures dans un environnement radio encombré.
- **Batterie** : affichée en vert à côté du sélecteur de codec lorsque BlueZ la remonte.

#### Le piège du mode mains-libres (`HFP / mSBC`) et comment l'éviter
Sur Linux, dès qu'une application (visioconférence, Discord, jeu avec chat vocal) demande l'accès au microphone du casque, Bluetooth bascule tout le casque du profil haute fidélité **A2DP** vers le profil téléphonie **HFP / mSBC (mono 16 kHz)** — le son devient immédiatement métallique et étouffé.

XM2 Spatial Studio gère deux protections :
- **Bannière d'alerte orange** : apparaît dès que le profil HFP est détecté, avec un bouton **`Forcer A2DP Hi-Res`** pour revenir en stéréo haute qualité en un clic.
- **Bouton `Lock A2DP`** : lorsqu'il est activé, le studio bloque automatiquement le basculement vers le mode mains-libres basse qualité afin de préserver l'écoute musicale (pensez à le désactiver temporairement uniquement si vous devez utiliser le micro intégré du casque plutôt que le micro du PC).

### 🔌 Mode Filaire (Jack 3,5 mm / DAC USB)

Lorsque le câble jack est branché sur la sortie casque analogique de l'ordinateur, deux contrôles essentiels apparaissent :

1. **Sélecteur acoustique `XM2 ANC ON` vs `Passif OFF`** :
   - **`XM2 ANC ON` (46 Ω, casque allumé)** : le Sony WH-1000XM2 utilise son propre amplificateur et sa correction interne Sony — sa courbe de réponse ressemble à celle du Bluetooth.
   - **`Passif OFF` (16 Ω, batterie vide ou casque éteint)** : toute l'électronique interne Sony est coupée. Acoustiquement, la coque fermée crée une **résonance caverneuse autour de `230 Hz`**, une **chute des sous-graves sous `55 Hz`** et un **creux prononcé à `2,85 kHz`**. En sélectionnant `Passif OFF`, l'application bascule automatiquement sur une correction acoustique dédiée (`+4.2 dB` de sous-graves, `-6.5 dB @ 230 Hz`, débouchage des voix et de l'air) qui métamorphose littéralement le casque utilisé éteint.
2. **Fréquence d'échantillonnage native (`48.0 kHz` / `44.1 kHz` / `96.0 kHz` / `Auto Native`)** :
   - **`44.1 kHz`** : format natif des CD et d'une grande partie de la musique FLAC/streaming sans rééchantillonnage.
   - **`48.0 kHz`** : standard vidéo, cinéma, YouTube et jeux vidéo.
   - **`96.0 kHz`** : pour fichiers Hi-Res Studio Masters avec DAC USB compatible.
   - **`Auto Native (44.1–96k)`** : laisse PipeWire s'aligner dynamiquement sur la fréquence de la source quand la carte son le permet, évitant les conversions inutiles.

### 🔊 Curseur `Volume Matériel (%)`
Situé juste à droite du sélecteur de sortie physique : contrairement au volume logiciel des applis (qui ne doit pas être écrasé), il règle directement le **gain de sortie réel de votre casque / DAC** pour écouter à plein niveau numérique dans la chaîne DSP sans saturer vos oreilles.

---

## 5. Guide des 7 presets intégrés (et presets personnels)

Les presets règlent d'un seul geste l'ensemble moteur binaural, largeur, salle, upmix, EQ et limiteur :

| Preset | Moteur Spatial | Salle | Upmix 7.1 | Signature & Usage recommandé |
| :--- | :--- | :--- | :--- | :--- |
| **`Musique BS2B`** *(Défaut)* | `BS2B` (`700 Hz / 4.5 dB`) | Off | Off | **Écoute musicale universelle.** Préserve intacte la stéréo de studio et les timbres tout en supprimant la fatigue auditive « dans la tête ». |
| **`Pure Direct`** | `Direct 2.0` (`100 %`) | Off | Off | **Transparence mastering.** Uniquement votre correction AutoEq + limiteur True-Peak `-0.3 dBTP`, zéro traitement spatial ni crossfeed. |
| **`Cinéma Précis`** | `SOFA / HRIR` (`MIT KEMAR`) | `12 %` (`16 ms`) | `Auto` (`48 %`) | **Films, séries et vidéos.** Spatialisation 3D équilibrée hors de la tête, dialogues centrés et clairs (`FC +1.5 dB`), grave maîtrisé. |
| **`Cinéma Large`** | `SOFA / HRIR` (`Cinéma Auditorium`) | `20 %` (`24 ms`) | `Auto` (`62 %`) | **Blockbusters et concerts live.** Effet grande salle de cinéma, scène très large (`120 %`), surround présent et impact LFE renforcé (`+2.0 dB`). |
| **`Gaming`** | `HRIR` (`Gaming Competitive`) | Off *(sec)* | `Auto` (`50 %`) | **FPS et jeux immersifs.** Convolution anéchoïque sans aucune réverbération brouillonne, bas-grave allégé et léger boost `3.5 kHz` pour entendre pas et rechargements. |
| **`Nuit / Dialogues`** | `Param 3D` (`90 %`) | `10 %` (`14 ms`) | `Auto` (`60 %`) | **Écoute à faible volume le soir.** Voix remontées (`FC +4.5 dB` + EQ présence), explosions adoucies (`LFE -6 dB`), Isotonie activée à `62 Phon` pour garder du relief sans réveiller la maison. |
| **`Bypass`** | Bypass actif | — | — | **Point de comparaison neutre.** Son d'origine égalisé en volume (`A/B Match`) pour vérifier ce que le studio améliore objectivement. |

**Gérer la bibliothèque de profils :**
- La bibliothèque de profils (en haut à gauche) permet de **rechercher** un profil, filtrer par **catégorie**, marquer des **favoris** locaux (`★`), **sauvegarder**, **importer / exporter** (`.json`) et supprimer vos profils personnalisés. Un indicateur **`Modifié`** signale toute déviation par rapport au profil chargé.
- **Modes d'affichage & raccourcis :** ouvrez le menu d'affichage (en haut à droite) pour choisir le thème (**Studio Ivory** clair, **Studio Graphite** sombre ou **Système**), activer le **Mode Focus** (`F`) ou passer en **Vue Compacte** (`M`) pour l'écoute quotidienne. La palette **`Ctrl + K`** donne accès à toutes les commandes au clavier.

---

## 6. Les 4 moteurs de spatialisation binaurale

Panneau supérieur droit (**Moteur Binaural**) : chaque mode offre une philosophie acoustique différente, sélectionnable à chaud sans coupure.

### 1. `Direct 2.0` (`Pur`) — Pureté stéréo & contrôle Mid/Side
Ne mélange jamais la gauche et la droite. Seul le curseur **`Largeur Stéréo Mid/Side` (`0 %` à `150 %`)** agit sur le rapport entre le centre (`Mid = G+D`) et les côtés (`Side = G-D`) :
- À **`100 %`**, le signal traverse sans aucune altération spatiale.
- Entre **`105–120 %`**, la stéréo s'élargit légèrement sans artefacts.
- Utile pour le monitoring pur ou les morceaux déjà enregistrés en prise binaurale naturelle.

### 2. `BS2B` (`Crossfeed`) — Écoute hi-fi reposante (moteur `libbs2b`)
Inspiré du filtre de Bauer, ce moteur reproduit ce qui se passe devant une vraie paire d'enceintes hi-fi :
- Les fréquences **aiguës** restent focalisées dans leur oreille d'origine (tête faisant obstacle).
- Une petite fraction filtrée du **grave et du bas-médium** est envoyée vers l'oreille opposée avec un micro-délai naturel.

**Ce que ça change :** sur du jazz ancien, du rock années 60-70 ou de l'électro avec des instruments panés 100 % à gauche ou à droite, la tension disparaît instantanément ; la scène se recentre légèrement devant le front sans colorer les timbres.

**Réglages disponibles :**
- **`Fréquence Coupure` (`300 – 1600 Hz`)** : fréquence en dessous de laquelle l'oreille opposée commence à recevoir le signal. Plus c'est bas (`650–700 Hz`), plus l'effet reste discret dans le médium/aigu.
- **`Crossfeed` (`1.0 – 12.0 dB`)** : niveau d'atténuation du mélange envoyé vers l'oreille opposée (**plus la valeur en dB est basse**, plus le mélange croisé entre oreilles est présent ; **plus elle est élevée**, plus la stéréo reste large et discrète).
- **3 courbes pré-calibrées en un clic** :
  - **`Jan Meier` (`650 Hz / 9.5 dB`)** : le plus discret et transparent (`-9.5 dB` de feed) — conserve une large séparation stéréo tout en adoucissant la fatigue d'écoute sur les albums modernes.
  - **`Chu Moy` (`700 Hz / 4.5 dB`)** *(défaut)* : l'équilibre hi-fi de référence `libbs2b` pour 90 % des musiques.
  - **`Subtil` (`750 Hz / 3.0 dB`)** : couplage plus marqué (`-3.0 dB`), utile pour recentrer fortement les vieux mixages « hard-panned » (Beatles, Miles Davis) où un instrument est isolé dans une seule oreille.

### 3. `Param 3D` (`ITD/ILD`) — Modèle physique de tête réglable
Simule mathématiquement deux enceintes (ou 8 enceintes en 7.1) autour d'une tête sphérique, avec chaque paramètre ajustable selon votre anatomie :
- **`Largeur Scène` (`30–160 %`)** : écarte plus ou moins les enceintes frontales gauche et droite.
- **`Rayon Tête (ITD)` (`50–150 %`)** : ajuste le **décalage temporel entre les deux oreilles** (Interaural Time Difference). Si vous trouvez l'image trop proche ou pas assez large, augmentez-le vers `105–120 %`.
- **`Ombre de Tête (ILD)` (`0–12 dB`)** : atténue les aigus reçus par l'oreille opposée à la source, exactement comme le fait le crâne humain dans la réalité.
- **`Distance` (`0.5–4.0 m`)** : éloigne la scène virtuelle en réduisant légèrement le rapport direct/réverbération de proximité.

### 4. `SOFA / HRIR` (`Convolution`) — Spatialisation 3D acoustique
C'est le moteur le plus immersif : au lieu de simples filtres, il convolve chaque canal (`FL, FC, FR, SL, SR, RL, RR, LFE`) avec une **véritable empreinte acoustique 3D (Head-Related Impulse Response)** mesurant comment votre pavillon d'oreille, votre tête et vos épaules filtrent le son sous chaque angle.

**Profils intégrés :**
- **`MIT KEMAR DF-Equalized (SOFA AES69)`** : mesures acoustiques réelles issues du mannequin acoustique KEMAR (MIT). *Particularité XM2 Spatial Studio :* les données anéchoïques brutes sont automatiquement nettoyées par une **égalisation en champ diffus à phase minimale (DFE)** qui supprime la signature de l'enceinte de mesure d'origine tout en conservant intactes les indices directionnels 3D. Résultat : une immersion 3D bluffante tout en gardant des graves profonds et des voix naturelles.
- **`Studio Nearfield Control Room`** : régie de mastering traitée acoustiquement (écoute enceintes de proximité très propre).
- **`Cinéma Auditorium Wide Stage`** : grande salle de cinéma avec réflexions latérales enveloppantes.
- **`Gaming Competitive Pinpoint`** : profil sec et ultra-court (`384 taps`) maximisant la distinction avant/arrière et gauche/droite sans aucun écho.

**Importer vos propres fichiers (`.SOFA / .WAV`) :**
Vous pouvez charger n'importe quelle base **SOFA AES69 (`.sofa`)** adaptée à votre morphologie ou n'importe quelle impulsion **HeSuVi 14 canaux (`.wav`)** (ainsi que `7ch` / `6ch`) via le bouton **`.SOFA / .WAV`**. Le studio rééchantillonne automatiquement l'impulsion à la fréquence active et l'applique sans coupure.

---

## 7. Salle & Réflexions Précoces, Upmix 2.0 → 7.1 et Radar de calibration

### Salle & Réflexions Précoces
Dans la vraie vie, nous reconnaissons la position d'une enceinte grâce aux quelques millisecondes qui suivent le son direct (les premiers rebonds sur les murs latéraux et le sol).
- **`ACTIF / OFF`** : active ce bloc de 6 réflexions précoces croisées.
- **`Mix` (`0–55 %`)** : dosage des réflexions. Restez entre **`8 %` et `18 %`** pour donner de l'air et externaliser le son sans effet « salle de bain ».
- **`Taille` (`8–45 ms`)** : distance des murs virtuels (petit studio vers `12–16 ms`, salon vers `20–26 ms`, cinéma au-delà).
- **`Amorti HF` (`10–90 %`)** : absorption des aigus par les meubles/rideaux virtuels. Plus la valeur est haute, plus les réflexions deviennent chaudes et douces à l'oreille.

### Upmix 2.0 → 7.1
Extrait les informations ambiantes et vocales d'une source stéréo pour répartir l'espace sur la scène 7.1 virtuelle :
- **Badge temps réel (`ENTRÉE 2.0` vs `5.1/7.1 NATIF`)** : vous indique si l'application envoie un flux stéréo classique ou un vrai flux cinéma/jeu multicanal.
- **Modes `Off` / `Auto` / `Force`** :
  - **`Off`** : le stéréo reste uniquement sur `FL/FR`. À privilégier pour la musique stéréo pure.
  - **`Auto`** *(recommandé pour films/jeux)* : active automatiquement l'upmix quand la source est stéréo (`2.0`) mais se **coupe tout seul dès qu'une vraie piste `5.1` ou `7.1` est détectée** afin de ne jamais dénaturer un mixage multicanal natif.
  - **`Force`** : force le traitement même sur source déclarée multicanale.
- **Réglages détaillés :**
  - **`Intensité Upmix` (`0–100 %`)** : ampleur globale de l'enveloppement surround.
  - **`Extraction Voix (FC)` (`0–120 %`)** : extrait le signal commun `G+D` (les dialogues) vers l'enceinte centrale virtuelle pour ancrer la parole face à vous.
  - **`Délai Haas Arrière` (`5–30 ms`)** : retarde légèrement les enceintes arrière et latérales (`SL/SR/RL/RR`) par rapport au front (`FL/FR`) pour éviter qu'elles n'attirent l'attention au détriment de l'avant (effet de précédence de Haas).
  - **`Crossover LFE` (`45–180 Hz`)** : fréquence limite dirigée vers le caisson virtuel `LFE`.

### Spatial Field 7.1 & Console 8 Canaux
Le panneau gauche (**Spatial Field**) propose une **vue schématique** temps réel des 8 enceintes virtuelles (qui se déplacent selon `Largeur de scène` et `Distance`), avec repères angulaires (`0°` à `180°`), frontières schématiques de salle et représentation distincte selon le moteur binaural actif (`Direct 2.0`, `BS2B`, `Param 3D`, `SOFA / HRIR`).

- **Test individuel d'enceinte** : cliquez directement sur une pastille (`FL`, `FC`, `FR`, `SL`, `SR`, `RL`, `RR`, `LFE`) ou sur son bouton dans la console. Choisissez **`Bruit rose`** (idéal pour juger l'équilibre spectral et la position) ou **`440 Hz`** (tonalité pure pour repérer un déséquilibre droite/gauche). Re-cliquez pour couper.
- **`Test 360°`** : lance automatiquement le signal test autour de votre tête canal après canal (`FL → FC → FR → SR → RR → RL → SL → LFE`).
- **Console 8 canaux** : chaque tranche verticale regroupe le bouton test, un vumètre d'entrée temps réel, un fader vertical (`-12` à `+12 dB`, double-clic pour `0.0 dB`), et les boutons **`M` (Mute)** et **`S` (Solo)**. Pratique par exemple pour remonter légèrement les dialogues (`FC +2 dB`) ou calmer le caisson (`LFE -3 dB`) sur un film.

---

## 8. Correction acoustique AutoEq et Égaliseur Pro-Q

Le grand panneau central combine une courbe cible casque (**AutoEq**) et un **égaliseur paramétrique interactif à 12 bandes** calculé en 64 bits.

### AutoEq (courbe pointillée ambre)
Vous y retrouvez plusieurs profils calibrés hors-ligne et extensibles :
- **`Sony WH-1000XM2 — BT / ANC ON (Harman 2018)`** : profil recommandé pour l'écoute plaisir/hi-fi. Dégraisse la bosse de `175 Hz`, révèle les voix (`1.5–3.2 kHz`) et ajoute un peu d'air à `6.5–10 kHz` tout en gardant un beau niveau de sous-graves (`65 Hz`).
- **`Sony WH-1000XM2 — Studio Monitor Neutral (Rtings)`** : plus analytique et plus sec dans le grave (`-2.8 dB` sous `105 Hz`), idéal si vous recherchez la fidélité de monitoring studio.
- **`Sony WH-1000XM2 — Filaire Jack Allumé (ANC ON, 46 Ω)`** / **`Filaire Jack Éteint (Passif, 16 Ω)`** : automatiquement sélectionnés lorsque vous basculez le mode filaire correspondant.
- **`Jabra Elite 5 — Harman In-Ear`** / **`Flat Reference`** : autres références prêtes à l'emploi.

**Curseur `Intensité` (`0–100 %`) :**
Permet de doser l'ampleur de la correction à votre goût sans tout reconstruire. Par exemple, si vous trouvez `100 %` légèrement trop clair à vos oreilles, descendez à **`70–80 %`** : l'application recalcule instantanément l'amplitude de chaque bande AutoEq tout en conservant sa précision.

**Importer pour un autre casque (`Importer .txt` / Actualiser) :**
Le bouton **`Importer .txt`** accepte n'importe quel fichier standard `ParametricEQ.txt` issu du projet AutoEq / EqualizerAPO / Squiglink. Le bouton flèches circulaires télécharge la dernière révision officielle Rtings depuis GitHub.

### Égaliseur Pro-Q & Analyseur de spectre FFT
Sur le graphique logarithmique (`20 Hz – 20 kHz`) :
- **6 couches activables indépendamment** dans la légende en haut à droite : **`Totale`** (trait plein cuivre), **`AutoEq`** (tirets), **`Manuel`** (pointillés), **`Bande`** (cloche sélectionnée), **`FFT`** (spectres *Pre* et *Post* avec option `Tilt +4.5 dB/oct` / `Plat`) et **`Crêtes`** (*Peak Hold*).
- **Échelles verticales dynamiques (`±3`, `±6`, `±12`, `±24 dB`)** : zoomez à `±3 dB` ou `±6 dB` pour les retouches chirurgicales ou dézoomez à `±24 dB`.
- **Inspecteur contextuel & Tableau des bandes (`Tableau`)** : éditez précisément Type, Fréquence, Gain et `Q` à proximité du point ou dans le tableau complet accessible au clavier.
- **Mémoires EQ (`Mém. A` / `Mém. B`) & Historique (`Ctrl+Z` / `Ctrl+Shift+Z`)** : comparez deux courbes EQ/AutoEq locales sans modifier le volume de référence ni les protections, et annulez ou rétablissez chaque modification.

**Gestes directs sur la courbe et les curseurs :**
- **Cliquer-glisser un point (`1`..`12`)** : modifie simultanément la **fréquence (`Hz`)** et le **gain (`dB`)** en une opération annulable.
- **Molette de souris** *(ou **`Shift + glisser verticalement`**)* : élargit ou resserre le facteur **`Q`**.
- **Double-clic sur un point existant** *(ou **`Alt + clic`**)* : remet son gain à `0.0 dB`.
- **Double-clic dans le vide** : crée immédiatement une nouvelle bande à cet endroit (jusqu'à **12 bandes**).
- **Clic sur la valeur d'un curseur** : ouvre une saisie numérique directe au clavier (`Double-clic` ou `Suppr` pour réinitialiser).

**Types de filtres disponibles dans la barre inférieure :**
- **`Bell (PK)`** : cloche polyvalente pour corriger ou colorer une zone ciblée.
- **`Low-Shelf (LSC)`** / **`High-Shelf (HSC)`** : plateau doux pour relever ou calmer tout le bas du spectre ou tout l'aigu.
- **`High-Pass (HP)`** : coupe les fréquences infrasonores inutiles (utile sous `25–30 Hz` pour gagner en propreté).
- **`Low-Pass (LP)`** : adoucit l'extrême aigu.
- **`Notch (NO)`** : coupure très étroite pour supprimer un sifflement précis.

---

## 9. Mastering, comparaison A/B objective et Isotonie Fletcher-Munson

Dans l'atelier **Studio & Flux**, la colonne **Observer & Protéger** regroupe la **chaîne du signal** C11 (en lecture seule), les VU-mètres calibrés, les **mesures observées** en direct, le résumé des **valeurs appliquées** (`Headroom`, `Makeup 0 LU`, `Écart A/B`) et les contrôles de dynamique :

### Lecture des VU-mètres (`L`, `R`, `GR`) et mesures observées
- **`L` et `R`** : affichent en temps réel le niveau moyen **RMS** (barre pleine) et la crête instantanée **Peak** (barre translucide), avec un trait horizontal indiquant le **Peak-Hold True-Peak** (suréchantillonné 4×). Les graduations adoptent un code couleur sémantique : vert (nominal), ambre (`-6` à `-1 dB`), rouge (`> -1 dB` / saturation).
- **`GR` (Gain Reduction)** : barre cuivre descendant du haut indiquant l'atténuation appliquée par le limiteur.
- **Tableau numérique** : expose `RMS G / D`, `Peak G / D`, `True Peak`, `Peak Hold`, `Réduction GR` et le compteur d'`Écrêtages`. En **Mode Éco**, l'analyseur indique explicitement *Analyseur en pause*.

### Le trio Headroom + `0 LU` + Limiteur True-Peak
- **`Auto-Headroom`** : calcule mathématiquement le pic maximal cumulé de vos filtres EQ + une marge de sécurité (`-0.3 dB`) pour qu'aucun signal continu ne sature l'étage d'égalisation 64 bits.
- **Compensation `Niveau 0 LU`** : réinjecte automatiquement le gain de compensation nécessaire pour maintenir un **volume perçu constant** (actif uniquement lorsque le limiteur True-Peak est activé).
- **`Ajustement préamp manuel` (`-12` à `+6 dB`)** : ajustement fin manuel du niveau de sortie DSP.
- **`Limiteur True-Peak (4×)`** (`Plafond` `-3.0` à `-0.1 dBTP`, `Relâchement` `20` à `250 ms`) : étage anti-saturation inter-échantillons avant le DAC. *Note : il prévient l'écrêtage numérique, mais ne limite pas la pression acoustique (SPL) physique dans le casque.*

### Comparaison A/B sans biais (`Actif` | `A/B` | `Brut`)
Situé en haut à droite de la barre de transport (raccourci **`B`**) :
- **`Actif`** : traitement XM2 Spatial Studio actif.
- **`A/B`** (*A/B Match*) : **comparaison objective à volume égal.** Coupe instantanément les traitements spatiaux, salle et EQ tout en alignant le signal brut au même niveau perçu (pondération K).
- **`Brut`** : bypass direct sans égalisation de volume.

### Isotonie (Phon) — Courbes Fletcher-Munson (ISO 226)
Notre oreille humaine perd naturellement sa sensibilité aux graves et à l'extrême aigu dès que l'on baisse le volume. Le soir à bas niveau, la musique semble plate, maigre et sans relief.
- En activant **`Isotonie (Phon)`** et en baissant le curseur sous la référence studio de `83 Phon` (par exemple vers **`60–65 Phon`** le soir, plage **`45–83 Phon`**), le studio ajoute automatiquement deux plateaux doux calculés selon l'échelle perceptive ISO-226 pour redonner de la chaleur dans le grave (`85 Hz`) et de la fraîcheur dans l'air (`9.2 kHz`) sans pousser le volume général.

---

## 10. Routage par application et mode Eco 0 %

### Panneau `Router par application` & `Sortie & moteur PipeWire`
Dans l'atelier **Studio & Flux** (colonne droite), toutes les applications produisant du son sont listées avec icône applicative, état explicite (**`Lecture`** ou **`Suspendu`**) et format exact (`2.0 Stéréo`, `5.1`, `7.1`, fréquence) :
- Le sélecteur à droite de chaque flux bascule à la volée entre **`DSP`** et **`Direct`** (ex. garder la musique et les films dans le DSP tout en routant un appel ou une DAW directement vers le matériel).
- Le bloc inférieur **`Sortie & moteur PipeWire`** affiche la sortie physique active, son volume matériel, les paramètres PipeWire (`kHz · 64-bit f64 · Quantum`) et l'interrupteur des analyseurs temps réel.

### Mode Éco (`Analyseur en pause`)
Cliquer sur **`Mode Éco`** dans le pied de page (ou couper **`Analyseurs temps réel`** dans le menu matériel / Studio & Flux) désactive l'envoi des paquets FFT et des niveaux par canal vers l'interface (~0 % CPU d'analyse), tout en affichant explicitement **« Analyseur en pause »**. Le traitement audio C11 **continue à 100 % sans interruption**.

---

## 11. Méthode pratique en 5 étapes pour trouver votre son idéal

Si vous débutez avec **XM2 Spatial Studio**, voici l'enchaînement le plus simple pour profiter immédiatement du meilleur résultat sur votre casque :

1. **Vérifiez votre sortie en haut à gauche** :
   - En Bluetooth, assurez-vous d'être en **`LDAC`** (ou `aptX HD` / `SBC-XQ`) avec **`Lock A2DP`** activé.
   - En filaire jack, vérifiez si votre casque est allumé (**`XM2 ANC ON`**) ou éteint (**`Passif OFF`**), et réglez le **Volume Matériel** vers **`85–100 %`** sur le slider de la barre supérieure puis ajustez votre confort au volume du casque ou du PC.
2. **Partez du preset `Musique BS2B`** sur une piste que vous connaissez par cœur (avec voix + basse + guitare ou piano).
3. **Ajustez l'AutoEq à votre oreille** :
   - Faites des allers-retours entre **`DSP ON`** et **`A/B Match`**.
   - Vous devez entendre immédiatement des voix mieux centrées et moins voilées, une basse plus propre qui n'empiète plus sur les médiums. Si vous préférez un peu plus de chaleur Sony ou au contraire davantage de clarté, glissez le curseur **`Intensité AutoEq`** entre **`75 %` et `100 %`**.
4. **Comparez votre moteur spatial préféré** :
   - Pour la musique pure : **`BS2B` (`Chu Moy` ou `Jan Meier`)** reste le plus fidèle aux timbres originaux.
   - Pour les films, séries et concerts : basculez sur **`Cinéma Précis`** (avec **`SOFA MIT KEMAR DF-Equalized`** et **`Upmix Auto`**). Si la scène semble un peu étroite ou trop proche, ajustez légèrement `Largeur Scène` (`100–115 %`) et `Mix Salle` (`10–15 %`).
5. **Le soir à faible volume** : activez **`Isotonie`** autour de **`62–68 Phon`** (ou cliquez directement sur le preset **`Nuit / Dialogues`**), puis cliquez sur **Réduire** pour placer l'application dans le System Tray et simplement profiter de votre musique.

---

## 12. FAQ & Dépannage rapide

- **Je dois passer un appel et le micro de mon XM2 ne marche plus :** vérifiez que **`Lock A2DP`** est décoché le temps de l'appel (il empêche volontairement Bluetooth de passer en mode mains-libres `HFP / mSBC`), puis réactivez-le ensuite pour retrouver la hi-fi **`LDAC`**.
- **L'upmix `Auto` affiche `ENTRÉE 2.0` sur un film :** votre lecteur ou navigateur décode probablement le film en stéréo avant de l'envoyer à PipeWire ; l'upmix `Auto` s'active alors normalement. Si votre lecteur envoie du `5.1` ou `7.1` natif (ex. `mpv` / `VLC` configuré en sortie multicanale), le badge passe automatiquement au vert **`5.1/7.1 NATIF`**.
- **J'utilise un autre casque ou des enceintes :** importez son fichier `ParametricEQ.txt` via **`Importer .txt`**, ou sélectionnez **`Flat Reference`** / cliquez sur **`Direct HW`** sur les flux concernés.
- **Plus aucun son ou sortie bloquée après un plantage PC :** lancez simplement `~/Documents/xm2_studio.sh --stop` (ou relancez puis quittez l'application) : le mécanisme anti-orphelins nettoie PipeWire et rétablit votre sortie matérielle d'origine.
