# Vos factures fournisseurs, sans recopie

Vous déposez le PDF d'une facture. Quelques secondes plus tard, elle est lue, contrôlée et rangée
dans un tableau de suivi. Si quelque chose semble faux, elle est mise de côté avec le motif.
**Rien n'est payé ni envoyé : c'est toujours une personne qui valide.**

Démonstration réalisée avec n8n et une intelligence artificielle qui tourne sur l'ordinateur.
Vos factures ne partent pas sur Internet. Toutes les sociétés et tous les montants montrés ici sont fictifs.

## Ce que vous voyez

**1. Vous déposez la facture**, puis le résultat s'affiche.

![Formulaire de dépôt](docs/captures/1-formulaire.png)
![Résultat après dépôt](docs/captures/2-resultat.png)

**2. Le tableau se remplit.** Les échéances à moins de 7 jours, ou dépassées, s'affichent en haut.

![Tableau de suivi avec alertes](docs/captures/3-suivi.png)

| Statut | Ce que cela veut dire |
|---|---|
| à valider | Les contrôles sont passés. À vous de donner votre accord. |
| à confirmer | Premier IBAN reçu de ce fournisseur : vérifiez-le avec lui avant de valider. |
| à vérifier | Total faux, information manquante, doublon, IBAN modifié, absent ou illisible, changement de RIB annoncé, ou document qui n'est pas une facture. |
| en attente de lecture | L'IA est indisponible. La facture est conservée et sera relue automatiquement. |
| validée, rejetée | Votre décision, prise avec les boutons du tableau. |
| payée | À poser à la main dans n8n. Arrête l'alerte. |

**3. Vous validez ou rejetez**, après une page de confirmation. Un simple lien ne peut rien modifier.
Si l'IBAN d'un fournisseur change, la facture est bloquée : c'est une fraude courante. La comparaison se
fait avec le dernier IBAN que vous avez validé. Elle est aussi bloquée si cet IBAN habituel manque, si la facture
parle de virement ou de RIB sans IBAN valide, ou si elle annonce un changement de coordonnées bancaires.
À l'écran, seuls les 4 derniers caractères d'un IBAN sont affichés.

![Confirmation avec RIB modifié](docs/captures/5-confirmation.png)

Une échéance écrite « à réception », « 30 jours » ou « 30 jours fin de mois » est calculée, et toujours signalée comme telle.

## Est-ce fiable ?

Le test dépose 25 documents fictifs. Au passage du 24/12/2026, **24 sur 25 ont donné le résultat attendu**.
Le seul écart est une fausse alerte : la facture 23 est bien lue, mais elle propose un paiement « par chèque ou virement »
sans donner d'IBAN. Elle passe donc « à vérifier » depuis que le contrôle du RIB est plus strict. C'est voulu.

**Le chiffre le plus parlant : 4 sur 5 sur des factures jamais vues.** Les factures 21 à 25 ont été créées après
les réglages, avec leurs valeurs attendues écrites d'avance. Leur premier passage, avant toute correction, est gardé dans [docs/premier-passage.txt](docs/premier-passage.txt).

- **L'écart :** sur la facture 24, tout en tableaux, le contrôle avait écarté le bon numéro parce qu'il n'avait pas su
  l'associer à sa colonne. La facture était passée « à vérifier », avec le motif : aucune valeur fausse n'avait été gardée.
- **Corrigé depuis :** la facture 24 est maintenant bien lue. Ces 5 factures ne sont donc plus « jamais vues », et c'est
  le 4 sur 5 qu'il faut retenir.
- **À savoir :** ces 5 factures ont été écrites par l'auteur de la démo. De vraies factures seront plus variées.

**Les 20 premières** contiennent des pièges : doublon, total faux, échéance absente, devis, avoir, scan, IBAN modifié.
Elles sont toutes conformes, mais la démo a été ajustée dessus. Au départ, 17 sur 20 l'étaient :

- **Deux vraies erreurs de lecture**, corrigées dans la démo : un nom de fournisseur coupé en deux lignes, lu
  sans avertissement, et une échéance inventée par l'IA, que le contrôle avait écartée.
- **Une erreur dans le test lui-même :** la valeur attendue était « Garage Rouemoteur », alors que la facture affiche
  « GARAGE ROUEMOTEUR ». Cette valeur a été corrigée. Le 20ᵉ document conforme vient de là, pas d'une meilleure lecture.

Aucun montant faux n'est passé inaperçu. Le test simule aussi une panne de l'IA, de fausses lectures et des
validations frauduleuses. Tout est dans [docs/resultats.txt](docs/resultats.txt), erreurs comprises.

Une valeur lue par l'IA mais introuvable dans le PDF est effacée, jamais gardée « au cas où ».

## Les limites

- **Vingt-cinq documents, c'est peu.** Avec de vraies factures, plus variées, il y aura des erreurs. Un essai sur les vôtres est indispensable.
- **Les scans et les photos ne sont pas lus.** Ils passent « à vérifier ». Il faut un PDF contenant du texte.
- **L'alerte s'affiche dans la page de suivi**, il faut l'ouvrir. Aucun e-mail n'est envoyé.
- **Une facture sans échéance lue ne déclenche pas d'alerte.** Elle est « à vérifier ».
- **Un nom de fournisseur peut encore être mal lu.** S'il semble incomplet, la facture passe « à vérifier » avec le motif, parfois à tort, par exemple sous un slogan. Tous les cas ne sont pas repérés : comparez avec le PDF avant de valider.
- **Un doublon ou un IBAN modifié n'est repéré que si le nom du fournisseur est lu de la même façon.** Sinon, l'IBAN est traité comme un premier IBAN, donc « à confirmer ».
- **L'IBAN complet reste visible dans la table de n8n**, derrière votre compte.
- **Le contrôle du RIB donne de fausses alertes.** Une facture passe « à vérifier » si elle contient, sans IBAN, « règlement par virement »,
  « acompte reçu par virement », « compte n° 123 » ou « frais de tenue de compte ». C'est aussi le cas avec un IBAN connu et la phrase
  « en cas de changement de vos coordonnées, prévenez-nous », ou si un fournisseur au RIB déjà validé n'écrit pas son IBAN.
- **Le contrôle du RIB peut encore être contourné.** Si l'IBAN habituel est présent, un second numéro de compte illisible ou à l'ancien
  format, ajouté sans annoncer de changement, n'est pas signalé. Avant de payer, comparez toujours avec l'IBAN que vous connaissez.
- **Un acompte déjà versé n'est pas déduit.** Le tableau montre le total TTC, pas le reste à payer.
- **Une facture étrangère ou un avoir** demande une vérification à la main.
- **Pas de mot de passe sur le formulaire ni sur le tableau.** Ils ne sont accessibles que depuis cet ordinateur ; il faudrait les protéger avant de les partager.
- La page du formulaire charge une police chez Google et une icône chez n8n. Aucune facture n'est transmise.

## L'essayer

Il faut [Docker](https://www.docker.com/products/docker-desktop/), [Node.js](https://nodejs.org) et [Ollama](https://ollama.com/download). Testé sous Windows 11 uniquement.

1. Télécharger l'IA (6 Go) : `ollama pull ministral-3:8b`
2. Dans le dossier du projet : `npm run installer`
3. Attendre une vingtaine de secondes, puis déposer un PDF du dossier `factures` : <http://localhost:5678/form/depot-facture>
4. Ouvrir le tableau : <http://localhost:5678/webhook/suivi>

**Votre entreprise :** ouvrir <http://localhost:5678>, créer un compte (il reste sur l'ordinateur), puis changer
le nom et le SIRET dans l'étape `Réglages` et publier. Ils servent à ne jamais prendre votre entreprise pour le
fournisseur. Relancer `npm run installer` remet les valeurs de la démo.
Pour corriger une facture ou la marquer « payée », modifier sa ligne dans la table de données `factures`.

Pour relancer le test (environ 3 minutes) : `npm run test`.

![Le parcours complet dans n8n](docs/captures/4-workflow.png)
