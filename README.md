# CypherForge Studio

Suite locale d'outils pour préparer, inspecter et organiser des ressources FiveM/GTA V : mappings/MLO, props, armes, vêtements, chaînes/bijoux et véhicules.

## Objectif

CypherForge Studio vise à devenir un atelier visuel inspiré du confort de CodeWalker, tout en restant un projet web local moderne. Il fournit déjà :

- un viewport 3D temps réel avec orbite, grille et wireframe ;
- l'import local de fichiers par sélecteur ou glisser-déposer ;
- l'affichage de meshes `.glb`, `.gltf` et `.obj` ;
- la classification des formats FiveM/RAGE (`.ydr`, `.yft`, `.ydd`, `.ytd`, `.ybn`, `.ymap`, `.ytyp`, `.ymf`...) ;
- l'extraction prudente de métadonnées XML/JSON ;
- des checklists métier pour MLO, props, armes, vêtements/chaînes, véhicules et sécurité ;
- un export d'inventaire JSON ;
- un générateur de squelettes de ressources FiveM ;
- un audit XSS automatisé et des workflows GitHub.

## Limites importantes

Le projet ne peut pas et ne doit pas redistribuer les assets protégés de GTA V. Les formats binaires RAGE sont détectés mais ne sont pas encore rendus directement. Pour une future vue complète type CodeWalker, il faudra soit :

1. écrire des parseurs binaires spécialisés pour chaque format ;
2. convertir localement les assets vers des formats intermédiaires ouverts ;
3. intégrer un pipeline externe contrôlé par l'utilisateur.

Cette approche évite d'inclure des fichiers du jeu dans le dépôt.

## Installation

```powershell
npm install
npm run dev
```

Puis ouvrir l'adresse locale indiquée par Vite, normalement `http://127.0.0.1:5173`.

## Générer une ressource FiveM

```powershell
npm run create:resource -- --type mapping --name mon_mapping
npm run create:resource -- --type props --name pack_props
npm run create:resource -- --type weapons --name pack_armes
npm run create:resource -- --type clothing --name pack_vetements_chaines
npm run create:resource -- --type vehicles --name pack_vehicules
```

Par défaut, les ressources sont créées dans `generated/`. Il reste à y ajouter les assets binaires fournis localement et à compléter les métadonnées.

## Vérification

```powershell
npm run verify
```

Cette commande exécute l'audit XSS puis le build TypeScript/Vite.

## Raccourcis

- `W` : activer/désactiver le wireframe.

## Sécurité

Voir [SECURITY.md](SECURITY.md). Les points essentiels :

- pas de `innerHTML` avec des données dynamiques ;
- pas d'`eval`, `document.write` ou `javascript:` ;
- CSP restrictive dans `index.html` ;
- audit XSS en local et en CI ;
- CodeQL et dependency review sur GitHub.

## Structure

```text
src/
  modules/       classification métier et analyse d'assets
  security/      helpers DOM sûrs
  viewer/        viewport Three.js
tools/security/  audit XSS local
docs/            architecture et feuille de route
```

## Feuille de route courte

- [ ] Générateur de squelettes de ressources FiveM par type.
- [ ] Éditeur visuel de placements/proxys avec export JSON.
- [ ] Import/export de métadonnées `vehicles.meta`, `weapons.meta` et variations vêtements.
- [ ] Convertisseurs locaux vers formats ouverts.
- [ ] Parseur expérimental de fichiers RAGE, avec limites de sécurité strictes.
