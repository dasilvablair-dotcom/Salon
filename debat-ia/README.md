# Débat Claude et ChatGPT

Vous posez un sujet, Claude et ChatGPT (via Codex) débattent jusqu'à un accord, puis une conclusion est rédigée.
L'outil utilise vos abonnements, sans clé API.

## Installation (une seule fois)

1. Installez [Node.js](https://nodejs.org) 22 ou plus récent.
2. Dans un terminal :

```
npm install -g @anthropic-ai/claude-code @openai/codex
claude
codex login
```

`claude` sert ici à vous connecter à votre compte ; quittez-le ensuite avec `/exit`.

## Utilisation

Depuis ce dossier (`debat-ia`) :

```
node serveur.mjs
```

Ouvrez ensuite http://localhost:4321.

- **Intervenir** : votre message est lu au tour suivant.
- **Échanges maximum** : un échange = un message de chaque IA. S'il n'y a pas d'accord à la limite, la conclusion présente les deux positions.
- Chaque débat est enregistré dans `debats/` (non envoyé sur GitHub).

## À savoir

- Chaque message consomme vos quotas Claude et Codex. La discussion entière est renvoyée à chaque tour.
- Les IA partent d'un dossier vide et ne peuvent rien modifier. Collez dans votre message les informations utiles.
- Vos conversations existantes sur claude.ai et chatgpt.com ne sont pas visibles ici.
- Un accord entre deux IA n'est pas une preuve : vérifiez les points importants.
