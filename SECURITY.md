# Politique de sécurité

## Signalement

Ne pas publier de vulnérabilité dans une issue publique. Créer d'abord un signalement privé via GitHub Security Advisories ou contacter le mainteneur du dépôt.

## Règles de base du projet

- Aucun asset extrait de GTA V ne doit être commité.
- Aucune clé dérivée du jeu, secret, token, clé privée ou configuration personnelle ne doit être commitée.
- Les entrées utilisateur ne doivent jamais être injectées en HTML brut.
- Les URLs dynamiques doivent être limitées à `http:` et `https:` lorsqu'elles sont nécessaires.
- Les dépendances sont épinglées et auditées en CI.
- Le cache local GTA V reste hors du dépôt (`%USERPROFILE%\.cypherforge-studio\cache` par défaut).

## Backend local RAGE

Le pont `server/rage-bridge.mjs` est volontairement limité :

- écoute uniquement sur `127.0.0.1` ;
- CORS restreint aux origines Vite/preview locales ;
- aucune exécution de commande arbitraire : seuls des arguments contrôlés sont passés à `rage.exe` ;
- seules les archives `.rpf` situées sous l'installation GTA V détectée sont acceptées ;
- seules des extensions RAGE/métadonnées connues peuvent être extraites ;
- les chemins internes absolus, vides, relatifs dangereux ou contenant une traversée sont rejetés ;
- les fichiers servis doivent rester sous le dossier de cache validé ;
- les extractions sont bornées en nombre de fichiers et en taille totale.

Ces contrôles réduisent le risque d'utilisation du backend comme API de lecture disque générique, mais ils ne dispensent pas de maintenir le projet à jour.

## Parseurs binaires

Les fichiers RAGE sont traités comme des données non fiables. Les parseurs vendored et `RageRuntime` doivent conserver des limites de taille, de profondeur et de mémoire. Toute extension à de nouveaux formats binaires doit être revue contre les dépassements d'allocation, boucles et structures cycliques.

## Contrôles automatisés

- `npm run security:xss` : détecte `innerHTML`, `eval`, `document.write`, `javascript:` et autres motifs dangereux.
- `npm run security:audit` : vérifie les dépendances de production.
- GitHub Actions : build, audit XSS, dependency review et CodeQL.

## Limites connues

- Le projet est prévu pour un usage local sur la machine de l'utilisateur, pas pour être exposé sur un réseau.
- La lecture des archives GTA V dépend de `rage-cli`; ce composant externe doit être récupéré depuis sa source officielle et reconstruit lorsque possible.
- La CSP web ne remplace pas la validation des fichiers binaires côté parseur.
