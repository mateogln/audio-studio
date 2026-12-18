export type GlossaryTerm =
  | 'Q'
  | 'ITD'
  | 'ILD'
  | 'HRIR'
  | 'SOFA'
  | 'crossfeed'
  | 'upmix'
  | 'headroom'
  | 'true_peak'
  | 'iso_226'
  | 'lfe_crossover'
  | 'ab_match'
  | 'zero_lu';

export interface GlossaryEntry {
  term: string;
  summary: string;
}

export const ACOUSTIC_GLOSSARY: Record<GlossaryTerm, GlossaryEntry> = {
  Q: {
    term: 'Facteur Q (Qualité)',
    summary:
      'Définit la largeur de bande du filtre. Un Q bas (0.5–0.8) agit largement et musicalement ; un Q élevé (4–12) cible chirurgicalement une résonance étroite.',
  },
  ITD: {
    term: 'ITD (Interaural Time Difference)',
    summary:
      "Micro-retard temporel (jusqu'à ~0,7 ms) entre l'oreille proche et l'oreille opposée selon l'azimut de la source et le rayon de la tête.",
  },
  ILD: {
    term: 'ILD (Ombre de tête / Level Difference)',
    summary:
      'Atténuation des hautes fréquences et du niveau sur l’oreille opposée causée par la diffraction acoustique autour du crâne.',
  },
  HRIR: {
    term: 'HRIR (Head-Related Impulse Response)',
    summary:
      'Réponse impulsionnelle mesurant comment la tête, le torse et le pavillon d’oreille filtrent un son provenant de chaque direction 3D.',
  },
  SOFA: {
    term: 'Format SOFA (AES69)',
    summary:
      'Format normalisé de stockage de jeux HRIR/HRTF multicanaux permettant une convolution binaurale réaliste au casque.',
  },
  crossfeed: {
    term: 'Crossfeed BS2B',
    summary:
      'Mélange subtil et filtré en fréquence entre canaux gauche et droit, reproduisant la diaphonie naturelle devant deux enceintes pour réduire la fatigue.',
  },
  upmix: {
    term: 'Upmix 2.0 → 7.1',
    summary:
      'Extrait le centre vocal (FC), décorrèle l’ambiance surround (SL/SR/RL/RR) avec délai Haas et filtre le grave vers le LFE. En mode Auto, s’efface sur une source 5.1/7.1 native.',
  },
  headroom: {
    term: 'Auto-Headroom',
    summary:
      'Calcule la crête maximale de la courbe EQ combinée (AutoEq + Manuel + ISO-226) et applique une atténuation en amont avec marge de sécurité pour éviter l’écrêtage interne.',
  },
  true_peak: {
    term: 'Limiteur True-Peak (dBTP)',
    summary:
      'Suréchantillonnage 4× détectant les crêtes inter-échantillons avant le DAC pour empêcher l’écrêtage numérique. Il ne limite pas la pression acoustique (SPL) physique dans le casque.',
  },
  iso_226: {
    term: 'Isotonie ISO-226 (Phon)',
    summary:
      'Compense la baisse naturelle de sensibilité de l’oreille humaine dans le grave et l’extrême-aigu lors d’écoutes à faible volume par rapport à 83 Phon.',
  },
  lfe_crossover: {
    term: 'Crossover LFE (Linkwitz-Riley)',
    summary:
      'Fréquence de coupure passe-bas du canal d’effets graves (LFE) lors de l’upmix, maintenant les voix et médiums hors du canal sub-grave.',
  },
  ab_match: {
    term: 'Comparaison A/B Match',
    summary:
      'Bascule sur le signal brut en alignant son volume perçu sur celui du traitement actif afin d’évaluer l’EQ et la spatialisation sans biais de volume.',
  },
  zero_lu: {
    term: 'Compensation 0 LU',
    summary:
      'Rattrape la perte d’intensité induite par l’Auto-Headroom pour préserver un niveau perçu constant, actif uniquement lorsque le limiteur True-Peak est enclenché.',
  },
};
