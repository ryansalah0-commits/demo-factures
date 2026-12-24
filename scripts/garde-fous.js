// Le modèle peut se tromper : on donne aux nœuds de contrôle de fausses lectures et on vérifie leur décision.
// Le code testé est celui du workflow, lu dans workflows/factures.json. Aucun appel à Ollama.
const BASE = 'Société Test\nSIRET 000 000 050 00050\nFACTURE\nNuméro : T-1\nDate : 18/12/2026\nClient : Atelier Démo SARL\nSIRET 000 000 900 00012\nN° client : C-88\nN° de commande : K-77\n';
const TOTAUX = 'Total HT 512,00 €\nTVA 20 % 102,40 €\nTotal TTC 614,40 €\n';
const PDF = `${BASE}Échéance : 17/01/2027\n${TOTAUX}`;
const JUSTE = { type_document: 'facture', fournisseur: 'Société Test', siret_fournisseur: '000 000 050 00050', numero: 'T-1', date: '18/12/2026', echeance: '17/01/2027', conditions_paiement: '',
  total_ht: '512,00 €', total_tva: '102,40 €', total_ttc: '614,40 €' };
const A = 'FR229999900000DEMO000001100', B = 'FR729999900000DEMO000009900'; // IBAN fictifs, clé juste
const LT = 'LT119999900000000033'; // IBAN lituanien fictif, clé juste
const connu = [{ id: 1, fichier: 'autre.pdf', numero: 'X-1', cle_fournisseur: 'societetest', iban: A, statut: 'validée', updatedAt: '2026-12-01T10:00:00Z' }]; // le fournisseur a déjà un IBAN validé
const avecIban = (iban) => `${PDF}IBAN : ${iban.match(/.{1,4}/g).join(' ')}\n`;
const coupe = (haut, bas) => PDF.replace('Société Test\n', () => `${haut}\n${bas}\n`); // nom écrit sur deux lignes
const tableau = (titres, valeurs) => PDF.replace('Numéro : T-1', () => `${titres}\n${valeurs}`); // libellés sur une ligne, valeurs dessous
const delai = (texte) => [{ ...JUSTE, echeance: '', conditions_paiement: texte }, `${BASE}Paiement : ${texte}\n${TOTAUX}`];

export function testerGardeFous(workflow) {
  const code = (nom) => workflow.nodes.find((n) => n.name === nom).parameters.jsCode;
  const lancer = (nom, noeuds, entree) => new Function('$', '$input', '$now', code(nom))(
    (n) => ({ first: () => ({ json: noeuds[n] }) }), { first: () => ({ json: entree[0] }), all: () => entree.map((json) => ({ json })) }, null).map((i) => i.json);
  const reglages = Object.fromEntries(workflow.nodes.find((n) => n.name === 'Réglages').parameters.assignments.assignments.map((a) => [a.name, a.value]));
  // Toute la chaîne après le modèle : contrôle de la lecture, puis comparaison aux autres factures du fournisseur.
  const juger = (lu, pdf, autres = []) => {
    const [lecture] = lancer('Contrôler la lecture', { 'Facture à lire': { id: 99 }, 'Réglages': reglages, 'Extraire le texte': { text: pdf } },
      [{ message: { content: typeof lu === 'string' ? lu : JSON.stringify(lu) } }]);
    return lancer('Décider du statut', { 'Contrôler la lecture': lecture }, autres)[0];
  };
  const autre = (iban, statut, plus = {}) => ({ id: 1, fichier: 'autre.pdf', numero: 'X-1', cle_fournisseur: 'societetest', iban, statut, updatedAt: '2026-12-01T10:00:00Z', ...plus });
  const verifier = (cle) => (r) => r.statut === 'à vérifier' && (!cle || r[cle] === null);
  const calculee = (iso) => (r) => r.statut === 'à valider' && r.echeance === iso && /^calculée/.test(r.echeance_calcul);

  const groupes = {
    'Lecture': [
      ['lecture juste : acceptée', () => juger(JUSTE, PDF), (r) => r.statut === 'à valider' && r.ttc === 614.4 && !r.echeance_calcul],
      ['échéance inventée : écartée', () => juger(JUSTE, BASE + TOTAUX), verifier('echeance')],
      ['date de facture recopiée comme échéance : écartée', () => juger({ ...JUSTE, echeance: '18/12/2026' }, BASE + TOTAUX), verifier('echeance')],
      ['total « corrigé » par le modèle : écarté', () => juger(JUSTE, PDF.replace('614,40', '641,40')), verifier('ttc')],
      ['HT et TVA inversés : à vérifier', () => juger({ ...JUSTE, total_ht: '102,40 €', total_tva: '512,00 €' }, PDF), verifier()],
      ['devis pris pour une facture : refusé', () => juger(JUSTE, PDF.replace('FACTURE', 'DEVIS')), verifier('ttc')],
      ['réponse qui n\'est pas du JSON : à vérifier', () => juger('Voici la facture', PDF), verifier('ttc')],
    ],
    '1. RIB': [
      ['clé fausse : IBAN écarté', () => juger(JUSTE, avecIban(A.replace('1100', '1200'))), verifier('iban')],
      ['deux IBAN différents dans le PDF : à vérifier', () => juger(JUSTE, avecIban(A) + avecIban(B).split('\n').at(-2)), verifier('iban')],
      ['premier IBAN : à confirmer', () => juger(JUSTE, avecIban(A)), (r) => r.statut === 'à confirmer' && r.iban === A],
      ['même IBAN que le dernier validé : accepté', () => juger(JUSTE, avecIban(A), [autre(A, 'validée')]), (r) => r.statut === 'à valider'],
      ['IBAN différent : à vérifier, RIB modifié', () => juger(JUSTE, avecIban(B), [autre(A, 'validée')]), (r) => r.statut === 'à vérifier' && /^RIB modifié/.test(r.rib)],
      ...['à valider', 'à confirmer', 'à vérifier', 'rejetée'].map((s) => [`IBAN vu sur une facture « ${s} » : pas appris`, () => juger(JUSTE, avecIban(A), [autre(A, s)]), (r) => r.statut === 'à confirmer']),
      ['c\'est le dernier IBAN validé qui compte', () => juger(JUSTE, avecIban(A), [autre(A, 'validée', { decide_le: '2026-11-01T10:00:00Z' }), autre(B, 'validée', { id: 2, decide_le: '2026-12-01T10:00:00Z' })]), (r) => /^RIB modifié/.test(r.rib)],
      ['valider une facture met à jour l\'état des autres', () => lancer('État des factures', {}, [autre(A, 'validée'), autre(B, 'à confirmer', { id: 2, motif: '' })])[1], (r) => r.statut === 'à vérifier' && /^RIB modifié/.test(r.motif)],
      ['IBAN habituel absent de la facture : à vérifier', () => juger(JUSTE, PDF, connu), (r) => r.statut === 'à vérifier' && r.rib === 'IBAN habituel absent ou illisible'],
      ['IBAN habituel absent : même décision dans la page de suivi', () => lancer('État des factures', {}, [connu[0], { ...connu[0], id: 2, iban: null, statut: 'à valider', motif: '' }])[1], (r) => r.statut === 'à vérifier' && r.motif === 'IBAN habituel absent ou illisible'],
      ['ni IBAN connu ni mot bancaire : accepté', () => juger(JUSTE, PDF), (r) => r.statut === 'à valider'],
      ['prélèvement sur « votre compte bancaire » : accepté', () => juger(JUSTE, `${PDF}Il sera prélevé le 17/01/2027 sur votre compte bancaire.`), (r) => r.statut === 'à valider'],
      ['« carte bancaire », « tenir compte » : acceptés', () => juger(JUSTE, `${PDF}Payé par carte bancaire. Merci de tenir compte de nos horaires.`), (r) => r.statut === 'à valider'],
      ['« Nouvelle adresse » après l\'IBAN connu : accepté', () => juger(JUSTE, `${avecIban(A)}Nouvelle adresse : 3 rue du Test`, connu), (r) => r.statut === 'à valider'],
      ['« nouveau RIB » annoncé à côté de l\'IBAN connu : à vérifier', () => juger(JUSTE, `${avecIban(A)}Voici notre nouveau RIB`, connu), (r) => /changement de coordonnées/.test(r.motif)],
      ['contournement 1, IBAN lituanien sans le mot IBAN : lu, RIB modifié', () => juger(JUSTE, `${PDF}Merci de payer sur ${LT.match(/.{1,4}/g).join(' ')}\n`, connu), (r) => r.iban === LT && /^RIB modifié/.test(r.rib)],
      ['contournement 1 bis, le même avec une clé fausse : à vérifier', () => juger(JUSTE, `${PDF}Merci de payer sur LT00 ${LT.slice(4).match(/.{1,4}/g).join(' ')}\n`), (r) => verifier('iban')(r) && /sans IBAN valide/.test(r.motif)],
      ['contournement 2, RIB ancien format : à vérifier', () => juger(JUSTE, `${PDF}RIB : 99999 00000 DEMO0000033 00\n`), (r) => verifier('iban')(r) && /sans IBAN valide/.test(r.motif)],
      ['contournement 2 bis, le même sans le mot RIB : à vérifier', () => juger(JUSTE, `${PDF}99999 00000 DEMO0000033 00\n`), (r) => verifier('iban')(r) && /sans IBAN valide/.test(r.motif)],
      ['contournement 3, IBAN sur 2 lignes : lu, RIB modifié', () => juger(JUSTE, avecIban(B).replace('9000 00DE', '9000\n00DE'), connu), (r) => r.iban === B && /^RIB modifié/.test(r.rib)],
      ['contournement 4, IBAN en minuscules : lu, RIB modifié', () => juger(JUSTE, `${PDF}${B.toLowerCase()}\n`, connu), (r) => r.iban === B && /^RIB modifié/.test(r.rib)],
      ['contournement 5, IBAN avec des tirets : lu, RIB modifié', () => juger(JUSTE, `${PDF}${B.match(/.{1,4}/g).join('-')}\n`, connu), (r) => r.iban === B && /^RIB modifié/.test(r.rib)],
      ['contournement 6, changement annoncé sans numéro : à vérifier', () => juger(JUSTE, `${PDF}Attention, nos coordonnées ont changé. Contactez-nous.\n`), (r) => r.statut === 'à vérifier' && /changement de coordonnées/.test(r.motif)],
      ['contournement 6 bis, changement annoncé à côté de l\'IBAN connu : à vérifier', () => juger(JUSTE, `${avecIban(A)}Nos coordonnées bancaires ont changé.\n`, connu), (r) => r.statut === 'à vérifier' && r.iban === A && /changement de coordonnées/.test(r.motif)],
      ['le contrôle du RIB est identique dans les deux nœuds', () => ['Décider du statut', 'État des factures'].map((n) => code(n).match(/\/\/ --- état du RIB[\s\S]*fin de l'état du RIB ---/)[0]), ([x, y]) => x === y],
    ],
    '2. Erreurs silencieuses': [
      ['notre nom comme fournisseur : refusé', () => juger({ ...JUSTE, fournisseur: 'Atelier Démo SARL' }, PDF), verifier('fournisseur')],
      ['notre nom sans « SARL », en majuscules : refusé', () => juger({ ...JUSTE, fournisseur: 'ATELIER DÉMO' }, PDF), verifier('fournisseur')],
      ['notre SIRET comme fournisseur : refusé', () => juger({ ...JUSTE, siret_fournisseur: '00000090000012' }, PDF), verifier('fournisseur')],
      ['nom coupé en deux lignes : recollé', () => juger({ ...JUSTE, suite_fournisseur: 'Rivelle' }, coupe('Société Test', 'Rivelle')), (r) => r.fournisseur === 'Société Test Rivelle' && r.statut === 'à valider'],
      ['nom coupé : un RIB modifié est quand même repéré', () => juger({ ...JUSTE, suite_fournisseur: 'Rivelle' }, coupe('Société Test', 'Rivelle') + avecIban(B).split('\n').at(-2), [autre(A, 'validée', { cle_fournisseur: 'societetestrivelle' })]), (r) => /^RIB modifié/.test(r.rib)],
      ['suite inventée par le modèle : ignorée', () => juger({ ...JUSTE, suite_fournisseur: 'Rivelle' }, PDF), (r) => r.fournisseur === 'Société Test'],
      ['suite écrite ailleurs dans le PDF : ignorée', () => juger({ ...JUSTE, suite_fournisseur: 'Rivelle' }, `${PDF}Rivelle\n`), (r) => r.fournisseur === 'Société Test'],
      ['adresse prise pour la suite du nom : ignorée', () => juger({ ...JUSTE, suite_fournisseur: '9 chemin du Puits' }, coupe('Société Test', '9 chemin du Puits')), (r) => r.fournisseur === 'Société Test'],
      ['nom tronqué au milieu d\'une ligne : à vérifier', () => juger({ ...JUSTE, fournisseur: 'Société' }, PDF), (r) => r.statut === 'à vérifier' && /nom peut-être incomplet/.test(r.motif)],
      ['début du nom perdu, écrit sur la ligne du dessus : à vérifier', () => juger({ ...JUSTE, fournisseur: 'Gravier Noir' }, coupe('Transports', 'Gravier Noir')), (r) => r.statut === 'à vérifier' && /« Transports »/.test(r.motif)],
      ['début du nom perdu, sur la même ligne : à vérifier', () => juger({ ...JUSTE, fournisseur: 'Test' }, PDF), (r) => r.statut === 'à vérifier' && /« Société »/.test(r.motif)],
      ['« FACTURE » au-dessus du nom : accepté', () => juger(JUSTE, `FACTURE\n${PDF}`), (r) => r.statut === 'à valider'],
      ['nom suivi de « SARL » : accepté', () => juger(JUSTE, PDF.replace('Société Test\n', 'Société Test SARL\n')), (r) => r.statut === 'à valider'],
      ['notre nom coupé en deux lignes : refusé', () => juger({ ...JUSTE, fournisseur: 'Atelier', suite_fournisseur: 'Démo SARL' }, coupe('Atelier', 'Démo SARL')), verifier('fournisseur')],
      ['numéro de client pris pour le numéro : refusé', () => juger({ ...JUSTE, numero: 'C-88' }, PDF), verifier('numero')],
      ['numéro de commande pris pour le numéro : refusé', () => juger({ ...JUSTE, numero: 'K-77' }, PDF), verifier('numero')],
      ['tableau : numéro sous « N° facture » accepté', () => juger({ ...JUSTE, numero: 'T-9' }, PDF.replace('Numéro : T-1', 'N° facture N° client\nT-9 C-88')), (r) => r.numero === 'T-9'],
      ['tableau : « Date » et « Échéance » en deux colonnes, numéro accepté', () => juger({ ...JUSTE, numero: 'T-9' }, tableau('Facture Date Échéance Code client', 'T-9 18/12/2026 17/01/2027 C-88')), (r) => r.numero === 'T-9' && r.statut === 'à valider'],
      ['même tableau : code client refusé', () => juger({ ...JUSTE, numero: 'C-88' }, tableau('Facture Date Échéance Code client', 'T-9 18/12/2026 17/01/2027 C-88')), verifier('numero')],
      ['tableau : « Date échéance » en une colonne, numéro accepté', () => juger({ ...JUSTE, numero: 'T-9' }, tableau('N° client Date échéance N° facture', 'C-88 17/01/2027 T-9')), (r) => r.numero === 'T-9'],
      ['tableau : une valeur de trop, colonne incertaine, numéro refusé', () => juger({ ...JUSTE, numero: 'T-9' }, tableau('Facture Date Échéance Code client', 'T-9 18/12/2026 17/01/2027 C-88 Lyon')), verifier('numero')],
      ['tableau : numéro sous « N° client » refusé', () => juger({ ...JUSTE, numero: 'C-88' }, PDF.replace('Numéro : T-1', 'N° facture N° client\nT-9 C-88')), verifier('numero')],
    ],
    '3. TVA, délais, dates': [
      ['art. 293 B : TVA à 0, signalée', () => juger({ ...JUSTE, total_tva: '', total_ttc: '512,00 €' }, `${BASE}Échéance : 17/01/2027\nTotal HT 512,00 €\nNet à payer 512,00 €\nTVA non applicable, art. 293 B du CGI`), (r) => r.statut === 'à valider' && r.tva === 0 && /293 B/.test(r.note)],
      ['art. 293 B avec un montant de TVA : à vérifier', () => juger(JUSTE, `${PDF}TVA non applicable, art. 293 B du CGI`), verifier('tva')],
      ['TVA absente sans cette mention : à vérifier', () => juger({ ...JUSTE, total_tva: '' }, PDF), verifier('tva')],
      ['« à réception »', () => juger(...delai('à réception')), calculee('2026-12-18')],
      ['« 30 jours »', () => juger(...delai('30 jours')), calculee('2027-01-17')],
      ['« 30 jours fin de mois »', () => juger(...delai('30 jours fin de mois')), calculee('2027-01-31')],
      ['« 30 jours fin de mois le 10 » : pas deviné', () => juger(...delai('30 jours fin de mois le 10')), verifier('echeance')],
      ['délai inventé par le modèle : écarté', () => juger({ ...JUSTE, echeance: '', conditions_paiement: '30 jours' }, BASE + TOTAUX), verifier('echeance')],
      ['« 30 jours » des pénalités de retard : écarté', () => juger({ ...JUSTE, echeance: '', conditions_paiement: '30 jours' }, `${BASE}${TOTAUX}Pénalité après un retard de 30 jours`), verifier('echeance')],
      ['année sur 2 chiffres', () => juger({ ...JUSTE, date: '18/12/26', echeance: '17/01/27' }, PDF.replace('18/12/2026', '18/12/26').replace('17/01/2027', '17/01/27')), (r) => r.date_facture === '2026-12-18' && r.echeance === '2027-01-17' && r.statut === 'à valider'],
      ['« 26-12-05 », lisible dans les deux sens : pas deviné', () => juger({ ...JUSTE, date: '26-12-05' }, PDF.replace('18/12/2026', '26-12-05')), verifier('date_facture')],
    ],
  };
  let justes = 0, total = 0;
  const texte = [];
  for (const [titre, cas] of Object.entries(groupes)) {
    texte.push(titre);
    for (const [nom, faire, attendu] of cas) {
      let ok = false, detail = '';
      try { const r = faire(); ok = Boolean(attendu(r)); detail = [r.motif, r.rib, r.echeance_calcul].filter(Boolean).join(' ; '); } catch (e) { detail = `erreur : ${e.message}`; }
      total++; justes += ok;
      texte.push(`${ok ? 'OK    ' : 'ÉCART '} ${nom}${detail ? ` (${detail})` : ''}`);
    }
  }
  return { reussi: justes === total, resume: `Garde-fous : ${justes} sur ${total}`, texte };
}
