# Démo n8n : factures fournisseurs

Démo de portfolio : une petite entreprise dépose ses factures PDF, plus rien n'est recopié à la main.
Tout tourne en local. Données 100 % fictives. Le plan détaillé est dans `docs/plan.md`.

## Règles du projet
- Tout en français, simple, sans over-engineering. Pas de dépendance npm sans nécessité.
- Aucune commande git : signaler à l'utilisateur quand committer.
- Enchaîner les phases. S'arrêter seulement pour installer quelque chose, supprimer un fichier
  existant, ou si un choix change le résultat. Résumé de 5 lignes à la fin de chaque phase.
- Vérifier la doc n8n actuelle (docs.n8n.io) avant d'utiliser un nœud ou une commande.
- N'inventer aucun chiffre : `docs/resultats.txt` est écrit par `npm run test`, jamais à la main.
- Workflow exporté en JSON sans identifiants ni secret. `.env` n'est jamais commité.

## Règles métier
- Champs : fournisseur, numéro, date, échéance, HT, TVA, TTC, IBAN.
- Contrôles : HT + TVA = TTC, champs manquants, doublon (fournisseur + numéro).
- Au moindre doute : statut « à vérifier ». Une valeur illisible reste vide, jamais devinée.
- Une valeur lue par le modèle doit se retrouver dans le texte du PDF, sinon elle est écartée.
- Aucun paiement ni envoi : seul un humain valide une facture.
- IBAN : cherché dans le texte sans le modèle, clé vérifiée, comparé au dernier IBAN validé par un humain.
  Différent : « à vérifier, RIB modifié ». Premier : « à confirmer ». Jamais appris d'une facture non validée.
  IBAN habituel absent, mots bancaires sans IBAN valide, ou changement annoncé : « à vérifier ».
  À l'écran, seuls les 4 derniers caractères.
- Notre entreprise (nœud « Réglages ») n'est jamais le fournisseur. Le numéro doit suivre un libellé de facture.
- Une échéance calculée est toujours signalée. TVA à 0 seulement avec la mention « art. 293 B ».
- Valider ou rejeter : uniquement par la page de confirmation (POST avec jeton). Un GET ne modifie rien.
- Si Ollama ne répond pas, la facture est conservée « en attente de lecture » et relue plus tard.

## Commandes
- `npm run pdf` : régénère les 25 PDF depuis `factures/donnees.json` et `factures/modeles` (utilise Microsoft Edge).
- `npm run installer` : démarre n8n, importe et publie `workflows/factures.json`.
- `npm run test` : lit les 25 PDF, essaie les boutons, simule une panne et de fausses lectures dans des n8n jetables, puis écrit `docs/resultats.txt`.

## À savoir
- `docs/premier-passage.txt` garde le premier passage des factures 21 à 25 (4 sur 5) : ne jamais le modifier ni le remplacer.
- Dans n8n, ne jamais écrire `}}` à l'intérieur d'une expression (JSON compris) : elle se ferme trop tôt.
- La fonction `etatRib` existe dans deux nœuds, n8n ne partageant pas le code. Un test vérifie qu'elles sont identiques.
- n8n autorise par défaut tous les sites à lire un webhook : garder « Allowed Origins » sur chaque webhook.
- n8n ne peut pas ajouter de colonne à une table depuis un workflow : changer de colonnes demande une nouvelle table.
- Ne pas ajuster les PDF ni les valeurs attendues pour faire passer un test : publier l'écart.
- Une publication en ligne de commande est prise en compte en 15 secondes environ.
- Après une modification dans l'éditeur n8n, réexporter le workflow et relancer les tests.
