# Politique de sécurité

## Signalement

Ne pas publier de vulnérabilité dans une issue publique. Créer d'abord un signalement privé via GitHub Security Advisories ou contacter le mainteneur du dépôt.

## Règles de base du projet

- Aucun asset extrait de GTA V ne doit être commité.
- Aucun secret, token, clé privée ou configuration personnelle ne doit être commité.
- Les entrées utilisateur ne doivent jamais être injectées en HTML brut.
- Les URLs dynamiques doivent être limitées à `http:` et `https:` lorsqu'elles sont nécessaires.
- Les dépendances sont épinglées et auditées en CI.

## Contrôles automatisés

- `npm run security:xss` : détecte `innerHTML`, `eval`, `document.write`, `javascript:` et autres motifs dangereux.
- `npm audit --omit=dev --audit-level=high` : vérifie les dépendances de production.
- GitHub Actions : build, audit XSS, dependency review et CodeQL.

## Limites connues

Le viewer charge uniquement des fichiers choisis localement par l'utilisateur. Les formats binaires RAGE sont indexés mais ne sont pas encore désérialisés. Toute future intégration d'un parseur devra traiter les fichiers comme non fiables et imposer des limites strictes de taille, profondeur et allocations mémoire.
