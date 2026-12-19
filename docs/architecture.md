# Architecture CypherForge Studio

## Principes

1. **Local d'abord** : les fichiers ne sont pas envoyés vers un serveur.
2. **Aucun asset protégé dans Git** : l'utilisateur choisit ses fichiers localement.
3. **Rendu progressif** : formats ouverts affichés immédiatement, formats RAGE indexés puis convertibles.
4. **Sécurité par défaut** : DOM sûr, CSP, audit XSS, dépendances épinglées.

## Modules

### MLO & Mapping

Responsable des `.ymap`, `.ytyp`, `.ymf`, `.ydr`, `.ybn` et `.ytd`. À terme : visualisation des placements, hiérarchie rooms/portals, validation du manifest et contrôle des collisions.

### Props

Responsable des objets streamés. À terme : bibliothèque de props, aperçu, collision proxy, export de placements et validation des conventions `prop_*`.

### Armes

Responsable des modèles `w_*`, `weapons.meta`, `weaponarchetypes.meta` et composants. À terme : validation croisée nom/hash/modèle/munitions/composants.

### Vêtements & chaînes

Responsable des `.ydd`, textures et variations freemode. Les chaînes/bijoux sont traités comme accessoires/props selon le slot retenu. À terme : contrôle automatique de numérotation contiguë et détection des trous.

### Véhicules

Responsable des `.yft`, `.ytd` et fichiers meta véhicules. À terme : validation `modelName`/`txdName`/`handlingId`, conflits `modKits`, `lightSettings` et `sirenSettings`.

## Viewer

Le viewer actuel utilise Three.js et charge directement les formats ouverts GLB/GLTF/OBJ. Les formats RAGE nécessitent une couche de conversion ou un parseur binaire. Cette séparation est volontaire : le coeur du viewport ne doit jamais exécuter ou interpréter aveuglément des données binaires non fiables.

## Sécurité web

- Création DOM via `document.createElement` et `textContent`.
- Aucun HTML dynamique injecté.
- CSP sans `object-src` ni formulaires.
- Audit statique local et GitHub Actions.
