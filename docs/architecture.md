# Architecture CypherForge Studio

## Principes

1. **Local d'abord** : les fichiers du jeu et les assets de l'utilisateur ne sont pas envoyés vers un service distant.
2. **Aucun asset protégé dans Git** : seules les routines de lecture/conversion sont versionnées.
3. **Backend très étroit** : le pont local n'expose que des opérations validées, pas un accès disque générique.
4. **Rendu progressif** : formats ouverts affichés directement, formats RAGE parsés avec des limites strictes.
5. **Sécurité par défaut** : DOM sûr, CSP, audit XSS, dépendances épinglées.

## Vue d'ensemble

```text
Navigateur/Vite (127.0.0.1:5173)
  ├─ ForgeViewer Three.js
  ├─ RageRuntime TypeScript
  │    ├─ parseurs vendored GTA V Asset Preview
  │    └─ textures/drawables/ymap/ytyp → scène 3D
  └─ rageApi.ts
        ↓ HTTP JSON local uniquement
Pont Node.js (127.0.0.1:5174, server/rage-bridge.mjs)
  ├─ validation origines/extensions/chemins
  ├─ jobs de recherche/indexation
  └─ rage.exe
        ↓ lecture locale
Archives .rpf de l'installation GTA V de l'utilisateur
```

## Backend RAGE local

`server/rage-bridge.mjs` utilise `rage-cli` pour :

- détecter l'installation GTA V ;
- construire/interroger le catalogue SQLite local de `rage-cli` ;
- rechercher des fichiers dans les `.rpf` ;
- extraire temporairement des fichiers précis vers `%USERPROFILE%\.cypherforge-studio\cache` ;
- exporter des modèles individuels en `.glb`.

Le backend n'accepte que des extensions connues (`.ydr`, `.ydd`, `.yft`, `.ytd`, `.ymap`, `.ytyp`, `.ymf`, `.ybn`, `.ymt`, `.meta`, `.xml`). Les archives doivent être dans le dossier GTA V détecté. Les chemins servis sont résolus sous le cache et toute traversée est rejetée.

## Assemblage MLO

Le flux actuel est volontairement en plusieurs passes :

1. extraction des petits `.ymap` candidats ;
2. `rage resource dump` pour identifier l'instance `CMloInstanceDef` ;
3. corrélation de son hash avec le catalogue SQLite ;
4. extraction du `.ytyp` correspondant ;
5. lecture des entités MLO pour résoudre aussi les props partagés (`int_props`) qui ne sont pas dans le ytyp de la coquille ;
6. extraction des `.ydr/.ydd/.yft` et des `.ytd` directes/HD (`+hidr`, `+hifr`, `+hidd`, `+hi`) ;
7. envoi des fichiers au navigateur via URLs de cache validées ;
8. construction Three.js par `RageRuntime`.

Cela permet de reconstituer un intérieur complet sans copier le monde entier de GTA V.

## Modules métier

### MLO & Mapping

Responsable des `.ymap`, `.ytyp`, `.ymf`, `.ydr`, `.ybn` et `.ytd`. Le rendu assemble déjà les entités MLO et place la caméra dans la plus grande pièce non-`limbo`. À terme : affichage rooms/portals, occlusion, validation du manifest et export de mappings FiveM.

### Props

Responsable des objets streamés. Les props externes référencés par les MLO sont déjà résolus par hash de catalogue. À terme : bibliothèque, collision proxy, export de placements et validation `prop_*`.

### Armes

Responsable des modèles `w_*`, `weapons.meta`, `weaponarchetypes.meta` et composants. À terme : validation croisée nom/hash/modèle/munitions/composants.

### Vêtements & chaînes

Responsable des `.ydd`, textures et variations freemode. Les chaînes/bijoux sont traités comme accessoires/props selon le slot retenu. À terme : contrôle automatique de numérotation contiguë et détection des trous.

### Véhicules

Responsable des `.yft`, `.ytd` et fichiers meta véhicules. Le viewer RAGE lit déjà les fragments, mais la validation métier reste à faire : `modelName`/`txdName`/`handlingId`, conflits `modKits`, `lightSettings` et `sirenSettings`.

## Viewer et runtime RAGE

`ForgeViewer` fournit la scène Three.js, l'éclairage, l'orbite et le focus caméra. `RageRuntime` utilise les parseurs TypeScript vendored de GTA V Asset Preview pour construire les géométries et relier les textures.

Points techniques importants :

- GTA V est en coordonnées Z-up ; le viewer conserve cette convention pour les données RAGE.
- Les rotations des `CEntityDef` sont inversées dans les données RAGE ; le runtime applique la conjugaison du quaternion.
- Les textures de scène sont décodées à résolution réduite pour limiter la mémoire navigateur.
- Les matériaux attendent les textures externes et sont rafraîchis lorsque les `.ytd` arrivent.

## Sécurité web

- Création DOM via `document.createElement` et `textContent`.
- Aucun HTML dynamique injecté.
- CSP sans `object-src` ni formulaires.
- CORS limité aux origines locales Vite/preview.
- Audit statique local et GitHub Actions.

## Licence tierce

Les parseurs de `src/vendor/gta-preview/` dérivent de GTA V Asset Preview (GPL-3.0). Leur attribution se trouve dans `src/vendor/gta-preview/README.md` ; la licence racine est GPL-3.0.
