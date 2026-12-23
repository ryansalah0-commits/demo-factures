# Plan

## Choix techniques
| Sujet | Choix | Pourquoi |
|---|---|---|
| n8n | Docker, version stable figée (3.7.5), base SQLite | Un seul conteneur, rien d'autre à gérer |
| Ollama | Installé sur Windows, pas dans Docker | Selon la doc Ollama, les cartes Radeon RX 6000 passent par Vulkan sous Windows |
| Lecture du PDF | Texte extrait par n8n, puis envoyé au modèle | Plus simple et plus fiable que l'image ; un scan sans texte part « à vérifier » |
| Tableau de suivi | Data Table de n8n | Intégré, aucun compte externe |
| Alerte | Calculée à l'affichage de la page de suivi | Toujours à jour, et aucun envoi |
| IBAN | Recherche dans le texte et clé modulo 97, sans le modèle | Un calcul exact vaut mieux qu'une lecture par l'IA |
| Boutons | Page de confirmation, envoi POST avec un jeton par facture | Un lien ou un autre site ne peut rien modifier |
| PDF fictifs | HTML imprimé par Edge | Aucune dépendance à installer |

## Statuts
- `en attente de lecture` : PDF reçu, modèle indisponible, nouvel essai automatique.
- `à vérifier` : un contrôle a échoué, le motif est écrit en clair.
- `à confirmer` : contrôles passés, mais premier IBAN de ce fournisseur.
- `à valider` : contrôles passés, un humain doit encore valider.
- `validée`, `rejetée` : décision humaine, dans la page de suivi.
- `payée` : posé à la main dans n8n. Arrête l'alerte.

## Phases
0. Environnement, CLAUDE.md, plan.
1. Dix PDF fictifs et leurs valeurs attendues (`factures/donnees.json`).
2. Workflow : dépôt, lecture, contrôles, suivi, alerte, reprise après panne d'Ollama.
3. `npm run test` : dépose les 10 PDF, compare, écrit `docs/resultats.txt`, erreurs comprises.
4. README d'une page pour un non-développeur, avec limites et captures.
5. Améliorations : RIB, erreurs silencieuses, délais et TVA, boutons, 10 nouvelles mises en page.
6. Cinq factures jamais vues (21 à 25), lues une seule fois, résultat publié sans rien corriger.

## Date de référence des tests
Les échéances des PDF sont fixes. Les tests simulent donc le 23/12/2026, sinon le résultat
de l'alerte changerait chaque jour. En usage normal, l'alerte utilise la date du jour.
Alerte : échéance dans moins de 7 jours, ou déjà dépassée. À 7 jours pile, pas d'alerte.
