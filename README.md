# CypherForge Studio

Suite locale d'outils pour préparer, inspecter et organiser des ressources FiveM/GTA V : mappings/MLO, props, armes, vêtements, chaînes/bijoux et véhicules.

## Fonctionnalités actuelles

- viewport 3D temps réel avec orbite, grille et wireframe ;
- import local de fichiers par sélecteur ou glisser-déposer ;
- affichage de meshes `.glb`, `.gltf` et `.obj` ;
- rendu expérimental de fichiers RAGE loose files : `.ydr`, `.ydd`, `.yft`, `.ytd`, `.ymap`, `.ytyp` ;
- connexion locale à une installation GTA V existante grâce à `rage-cli` ;
- recherche dans les archives `.rpf` retail chiffrées, extraction temporaire en cache local et assemblage d'un MLO avec ses props intérieurs ;
- recherche d'objets originaux dans le catalogue GTA V et export web `.glb` ;
- classification des formats FiveM/RAGE et checklists métier ;
- export d'inventaire JSON ;
- générateur de squelettes de ressources FiveM ;
- audit XSS automatisé et workflows GitHub.

Le test de référence actuel assemble l'intérieur **Bahama Mamas** depuis les archives GTA V : 183 fichiers extraits, 341 entités MLO résolues, aucun placeholder dans la scène de test.

## Principe légal et données du jeu

Le projet ne contient et ne redistribue **aucun asset de GTA V**. Il lit uniquement les fichiers d'une installation GTA V présente sur le disque de l'utilisateur. Les clés nécessaires à la lecture des archives sont dérivées localement par `rage-cli` depuis le `GTA5.exe` de cette installation ; elles ne sont pas stockées dans ce dépôt.

Le cache extrait est écrit hors du dépôt, par défaut dans :

```text
%USERPROFILE%\.cypherforge-studio\cache
```

## Prérequis

1. Node.js 22.13 ou plus récent (le backend utilise `node:sqlite`).
2. Une installation GTA V valide, par exemple GTA V Legacy.
3. Le binaire `rage.exe` dans `tools/bin/rage.exe`.

`tools/bin/` est volontairement ignoré par Git. Pour reconstruire l'outil :

```powershell
git clone https://github.com/VIRUXE/rage-cli.git "$env:TEMP\rage-cli"
cd "$env:TEMP\rage-cli"
cargo build --release
Copy-Item target\release\rage.exe "C:\Users\CypherDev\Desktop\CypherForge-Studio\tools\bin\rage.exe"
```

Il est aussi possible de définir `RAGE_CLI_PATH` vers un binaire existant.

## Lancement

```powershell
npm install
npm run dev:full
```

`dev:full` démarre ensemble :

- l'interface Vite sur `http://127.0.0.1:5173` ;
- le pont local RAGE sur `http://127.0.0.1:5174`.

Pour démarrer seulement l'interface :

```powershell
npm run dev
```

## Utilisation GTA V / MLO

1. Lancer `npm run dev:full`.
2. Cliquer sur **Détecter GTA V**.
3. Si le catalogue n'existe pas encore, cliquer sur **Indexer GTA V** ; la première indexation peut prendre plusieurs minutes.
4. Dans **Maps / MLO dans les RPF**, chercher par exemple `bahama`, `fib`, `epsom` ou un préfixe de zone.
5. Cliquer sur **Extraire + assembler**.
6. Le backend cherche le `.ymap`, résout le `.ytyp`, les drawables, fragments et textures nécessaires, puis le navigateur assemble la scène.
7. Pour un MLO, la caméra est placée automatiquement dans la plus grande pièce intérieure connue.

La première extraction d'un MLO peut prendre une minute. Les extractions identiques sont ensuite réutilisées depuis le cache local.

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
npm run security:audit
```

`verify` exécute l'audit XSS puis le build TypeScript/Vite. L'audit npm des dépendances de production est actuellement propre.

## Raccourcis

- `W` : activer/désactiver le wireframe.

## Sécurité

Voir [SECURITY.md](SECURITY.md). Les points essentiels :

- pas de `innerHTML` avec des données dynamiques ;
- pas d'`eval`, `document.write` ou `javascript:` ;
- CSP restrictive dans `index.html` ;
- backend écoutant uniquement sur `127.0.0.1` avec CORS limité aux origines Vite locales ;
- validation stricte des archives, chemins internes, extensions extraites et chemins servis depuis le cache ;
- aucun secret, asset du jeu ou cache GTA V dans Git ;
- audit XSS en local et en CI ;
- CodeQL et dependency review sur GitHub.

## Structure

```text
server/            pont local Node.js vers rage-cli et les RPF GTA V
src/modules/       classification métier et analyse d'assets
src/rage/          client API local et runtime de rendu RAGE
src/security/      helpers DOM sûrs
src/vendor/        composants tiers et leurs attributions
src/viewer/        viewport Three.js
tools/security/    audit XSS local
docs/              architecture et feuille de route
```

## Licence et composants tiers

- Le projet est distribué sous **GPL-3.0** car les parseurs vendored de `src/vendor/gta-preview/` dérivent de [GTA V Asset Preview](https://github.com/MartinNelsonNCSS/gta_v_preview), GPL-3.0.
- `rage-cli` est un outil externe open source publié sous licence Unlicense : <https://github.com/VIRUXE/rage-cli>. Son binaire n'est pas commité ici.

## Limites connues

- Le streaming du monde complet de GTA V n'est pas encore implémenté : le flux actuel cible surtout les MLO et leurs dépendances.
- Les parseurs RAGE sont expérimentaux ; certains shaders, collisions ou variantes de fragments peuvent être incomplets.
- Les performances dépendent du nombre de textures et de fragments dans la zone extraite.

## Feuille de route courte

- [ ] Éditeur visuel de placements/proxys avec export JSON.
- [ ] Import/export de métadonnées `vehicles.meta`, `weapons.meta` et variations vêtements.
- [ ] Navigation caméra type CodeWalker plus complète.
- [ ] Streaming de zones extérieures par tuiles.
- [ ] Affichage rooms/portals/occlusion et export vers ressources FiveM.
