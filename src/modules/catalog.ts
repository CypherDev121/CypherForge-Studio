export type ModuleId = 'mapping' | 'props' | 'weapons' | 'clothing' | 'vehicles' | 'security';

export interface ForgeModule {
  id: ModuleId;
  title: string;
  subtitle: string;
  extensions: string[];
  checklist: string[];
}

export const forgeModules: ForgeModule[] = [
  {
    id: 'mapping',
    title: 'MLO & Mapping',
    subtitle: 'YMAP, YTYP, collisions, occlusion et organisation des intérieurs.',
    extensions: ['.ymap', '.ytyp', '.ymf', '.ydr', '.ytd', '.ybn', '.ymt'],
    checklist: [
      'Vérifier que _manifest.ymf existe pour chaque pack mapping.',
      'Contrôler les collisions .ybn avant le test en jeu.',
      'Documenter rooms/portals et limites de streaming.',
      'Garder les textures lourdes sous surveillance.'
    ]
  },
  {
    id: 'props',
    title: 'Props',
    subtitle: 'Objets streamés, mobilier, accessoires et collisions.',
    extensions: ['.ydr', '.ytd', '.ybn', '.obj', '.glb', '.gltf'],
    checklist: [
      'Nommer les props en minuscules avec le préfixe prop_.',
      'Ajouter une collision .ybn si le prop doit bloquer les joueurs.',
      'Vérifier les LODs et la visibilité à distance.',
      'Éviter les modèles trop lourds qui font crasher les clients.'
    ]
  },
  {
    id: 'weapons',
    title: 'Armes',
    subtitle: 'Armes addon, composants, métadonnées et cohérence des hash.',
    extensions: ['.ydr', '.ytd', '.meta'],
    checklist: [
      'Aligner le nom du modèle w_* avec weapons.meta.',
      'Définir weaponarchetypes.meta et les composants nécessaires.',
      'Déclarer les munitions et vérifier le hash WEAPON_*.',
      'Ajouter l’item côté inventaire uniquement après validation.'
    ]
  },
  {
    id: 'clothing',
    title: 'Vêtements & chaînes',
    subtitle: 'EUP, composants freemode, props de tête, bijoux et chaînes.',
    extensions: ['.ydd', '.ytd', '.ymt', '.yld'],
    checklist: [
      'Respecter la numérotation contiguë des drawables.',
      'Séparer mp_m_freemode_01 et mp_f_freemode_01.',
      'Ajouter les nouveaux vêtements à la fin pour éviter les décalages.',
      'Traiter les chaînes comme props/accessoires selon le slot choisi.'
    ]
  },
  {
    id: 'vehicles',
    title: 'Véhicules',
    subtitle: 'Addon/replace, handling, carcols, carvariations et liveries.',
    extensions: ['.yft', '.ytd', '.meta'],
    checklist: [
      'Vérifier modelName, txdName et handlingId.',
      'Contrôler les IDs modKits, lightSettings et sirenSettings.',
      'Limiter le poids des .yft pour éviter les crashs clients.',
      'Tester spawn, tuning, liveries et gyrophares.'
    ]
  },
  {
    id: 'security',
    title: 'Sécurité',
    subtitle: 'Audit XSS, dépendances, règles GitHub et bonnes pratiques.',
    extensions: ['.ts', '.js', '.html', '.lua'],
    checklist: [
      'Ne jamais injecter de données dynamiques avec innerHTML.',
      'Valider toutes les entrées côté serveur.',
      'Exécuter npm run security:xss avant chaque commit.',
      'Ne jamais publier d’assets GTA V protégés ou extraits du jeu.'
    ]
  }
];

export function moduleForExtension(extension: string): ForgeModule | undefined {
  return forgeModules.find((module) => module.extensions.includes(extension));
}
