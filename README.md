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
| à vérifier | Total faux, information manquante, doublon, ou document qui n'est pas une facture. |
| en attente de lecture | L'IA est indisponible. La facture est conservée et sera relue automatiquement. |
| validée, payée | Statuts que vous seul pouvez poser. « payée » arrête l'alerte. |

## Est-ce fiable ?

Le test dépose 10 documents fictifs, dont 4 pièges : un doublon, un total faux, une facture sans
échéance et un devis. Il simule aussi une panne de l'IA et des erreurs de lecture.
Le résultat complet, erreurs comprises, est dans [docs/resultats.txt](docs/resultats.txt).

Une valeur lue par l'IA mais introuvable dans le PDF est effacée, jamais gardée « au cas où ».

## Les limites

- **Dix documents, c'est peu.** Avec de vraies factures, plus variées, il y aura des erreurs. Un essai sur les vôtres est indispensable.
- **Les scans et les photos ne sont pas lus.** Ils passent « à vérifier ». Il faut un PDF contenant du texte.
- **L'alerte s'affiche dans la page de suivi**, il faut l'ouvrir. Aucun e-mail n'est envoyé.
- **Un doublon n'est repéré que si le fournisseur et le numéro sont les mêmes.**
- **Une facture étrangère ou un avoir** demande une vérification à la main.
- **Pas de mot de passe sur le formulaire ni sur le tableau.** Ils ne sont accessibles que depuis cet ordinateur ; il faudrait les protéger avant de les partager.
- La page du formulaire charge une police chez Google et une icône chez n8n. Aucune facture n'est transmise.

## L'essayer

Il faut [Docker](https://www.docker.com/products/docker-desktop/), [Node.js](https://nodejs.org) et [Ollama](https://ollama.com/download). Testé sous Windows 11 uniquement.

1. Télécharger l'IA (6 Go) : `ollama pull ministral-3:8b`
2. Dans le dossier du projet : `npm run installer` (en cas d'échec, relancer la même commande)
3. Attendre une vingtaine de secondes, puis déposer un PDF du dossier `factures` : <http://localhost:5678/form/depot-facture>
4. Ouvrir le tableau : <http://localhost:5678/webhook/suivi>

Pour valider ou corriger une facture : ouvrir <http://localhost:5678>, créer un compte (il reste sur
l'ordinateur), puis modifier la ligne dans la table de données `suivi_factures`.
Pour relancer le test (environ 3 minutes) : `npm run test`.

![Le parcours complet dans n8n](docs/captures/4-workflow.png)
