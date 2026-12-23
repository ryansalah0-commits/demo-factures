// Dépose les 25 PDF dans un n8n jetable, compare le tableau aux valeurs attendues
// et écrit docs/resultats.txt, erreurs comprises. Un second n8n jetable simule une panne d'Ollama.
// Les deux sont supprimés à la fin : le vrai tableau de suivi n'est jamais touché.
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { testerGardeFous } from './garde-fous.js';

const racine = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { documents, date_reference } = JSON.parse(readFileSync(join(racine, 'factures/donnees.json'), 'utf8'));
const workflow = JSON.parse(readFileSync(join(racine, 'workflows/factures.json'), 'utf8'));
const executer = promisify(execFile);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const EN_ATTENTE = 'en attente de lecture';
const CHAMPS = { fournisseur: 'fournisseur', numero: 'numero', date: 'date_facture', echeance: 'echeance', ht: 'ht', tva: 'tva', ttc: 'ttc' };
const NB_CHAMPS = Object.keys(CHAMPS).length + 2; // plus la fin de l'IBAN et « échéance calculée »

async function attendre(verifier, secondes, quoi) {
  const fin = Date.now() + secondes * 1000;
  while (Date.now() < fin) {
    const resultat = await verifier().catch(() => null);
    if (resultat) return resultat;
    await pause(500);
  }
  throw new Error(`délai dépassé (${secondes} s) : ${quoi}`);
}

// Un n8n neuf et isolé : son projet Docker, son port, son dossier de dépôts.
async function n8nJetable(nom, port) {
  const depots = mkdtempSync(join(tmpdir(), `${nom}-`));
  const adresse = `http://localhost:${port}`;
  const compose = (args, hote = 'host-gateway') => executer('docker', ['compose', '-p', nom, ...args], {
    cwd: racine, env: { ...process.env, N8N_PORT_LOCAL: String(port), DOSSIER_DEPOTS: depots, OLLAMA_HOTE: hote },
  });
  const tableau = async () => (await (await fetch(`${adresse}/webhook/suivi?format=json&date=${date_reference}`)).json()).lignes;
  return {
    depots, tableau, adresse,
    async demarrer(hote) {
      await compose(['up', '-d', '--wait'], hote);
      await compose(['exec', '-T', 'n8n', 'n8n', 'import:workflow', '--input=/workflows/factures.json'], hote);
      await compose(['exec', '-T', 'n8n', 'n8n', 'publish:workflow', `--id=${workflow.id}`], hote);
      await this.pret();
    },
    redemarrer: (hote) => compose(['up', '-d', '--wait'], hote),
    pret: () => attendre(async () => (await fetch(`${adresse}/form/depot-facture`)).ok && (await tableau()), 60, 'publication du workflow'),
    async deposer(fichier) {
      const formulaire = new FormData();
      formulaire.append('field-0', new Blob([readFileSync(join(racine, 'factures', fichier))], { type: 'application/pdf' }), fichier);
      const reponse = await fetch(`${adresse}/form/depot-facture`, { method: 'POST', body: formulaire });
      if (!reponse.ok) throw new Error(`dépôt refusé : HTTP ${reponse.status}`);
      return attendre(async () => (await tableau()).find((l) => l.fichier === fichier
        && (l.statut !== EN_ATTENTE || l.motif.startsWith('modèle indisponible'))), 260, `lecture de ${fichier}`);
    },
    async supprimer() {
      await compose(['down', '-v']).catch((e) => console.error(e.message));
      rmSync(depots, { recursive: true, force: true });
    },
  };
}

function comparer(doc, ligne) {
  const { attendu } = doc;
  const ecarts = [];
  const verifier = (quoi, voulu, obtenu) => {
    if ((voulu ?? null) !== (obtenu ?? null)) ecarts.push(`${quoi} : attendu ${JSON.stringify(voulu ?? null)}, obtenu ${JSON.stringify(obtenu ?? null)}`);
  };
  verifier('statut', attendu.statut, ligne.statut);
  const motifs = ligne.motif ? ligne.motif.split(' ; ') : [];
  if (attendu.motif ? !(motifs.length === 1 && motifs[0].startsWith(attendu.motif)) : motifs.length) {
    ecarts.push(`motif : attendu « ${attendu.motif ?? 'aucun'} » seul, obtenu « ${ligne.motif || 'aucun'} »`);
  }
  verifier('alerte', attendu.alerte, ligne.alerte);
  const avant = ecarts.length;
  for (const [cle, colonne] of Object.entries(CHAMPS)) verifier(cle, attendu.champs?.[cle], ligne[colonne]);
  verifier('fin de l\'IBAN', attendu.iban_fin, ligne.iban_fin);
  verifier('échéance calculée', Boolean(attendu.echeance_calculee), Boolean(ligne.echeance_calcul));
  return { ecarts, champsJustes: NB_CHAMPS - (ecarts.length - avant), silencieuse: ecarts.length > avant && ligne.statut !== 'à vérifier' };
}

// Point 4 : la vraie page de confirmation, comme dans un navigateur.
async function ouvrirConfirmation(n8n, id, action) {
  const html = await (await fetch(`${n8n.adresse}/webhook/decision?id=${id}&action=${action}`)).text();
  const lire = (t) => t.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return { html, champs: Object.fromEntries([...html.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)">/g)].map((m) => [m[1], lire(m[2])])) };
}
const envoyer = async (n8n, champs) => (await fetch(`${n8n.adresse}/webhook/decision`, { method: 'POST', body: new URLSearchParams(champs) })).status;

async function testerDecisions(n8n) {
  const essais = [];
  const noter = (nom, ok, detail = '') => essais.push(`${ok ? 'OK    ' : 'ÉCART '} ${nom}${detail ? ` (${detail})` : ''}`);
  const ligne = async (debut) => (await n8n.tableau()).find((l) => l.fichier.startsWith(debut));
  const statut = async (debut) => (await ligne(debut)).statut;
  const cible = await ligne('02'), avant = cible.statut;
  const { champs, html } = await ouvrirConfirmation(n8n, cible.id, 'valider');
  noter('ouvrir le lien « Valider » ne modifie rien', avant === await statut('02') && /<form method="post"/.test(html));
  const refuse = async (nom, envoi, code) => { const c = await envoyer(n8n, envoi); const s = await statut('02'); noter(nom, c === code && s === avant, `HTTP ${c}, statut inchangé : ${s === avant ? 'oui' : 'non'}`); };
  await refuse('envoi sans jeton : refusé', { id: cible.id, action: 'valider', confirme: 'oui' }, 403);
  await refuse('envoi avec un faux jeton : refusé', { ...champs, jeton: '00000000-0000-4000-8000-000000000000', confirme: 'oui' }, 403);
  await refuse('case de confirmation non cochée : refusé', champs, 400);
  await refuse('facture modifiée depuis l\'affichage : refusé', { ...champs, vu: 'à valider|ancien motif', confirme: 'oui' }, 409);
  let code = await envoyer(n8n, { ...champs, confirme: 'oui' });
  noter('confirmation complète : facture validée', code === 200 && await statut('02') === 'validée', `HTTP ${code}`);
  code = await envoyer(n8n, { ...champs, confirme: 'oui' });
  noter('deuxième envoi de la même décision : refusé', code === 409, `HTTP ${code}`);
  const rejet = await ligne('08');
  code = await envoyer(n8n, { ...(await ouvrirConfirmation(n8n, rejet.id, 'rejeter')).champs, confirme: 'oui' });
  const apres = await ligne('08');
  noter('rejet confirmé : facture rejetée, alerte arrêtée', code === 200 && apres.statut === 'rejetée' && rejet.alerte && !apres.alerte, `HTTP ${code}`);
  const scan = await ligne('16');
  noter('document illisible : validation impossible', !(await ouvrirConfirmation(n8n, scan.id, 'valider')).champs.jeton);
  const reponse = await fetch(`${n8n.adresse}/webhook/decision?id=${rejet.id}&action=valider`, { headers: { Origin: 'https://site-inconnu.example' } });
  const permis = reponse.headers.get('access-control-allow-origin');
  noter('un autre site ne peut pas lire ces pages', permis !== '*' && permis !== 'https://site-inconnu.example', `origine permise : ${permis ?? 'aucune'}`);
  const ibans = documents.filter((d) => d.modele).flatMap((d) => readFileSync(join(racine, 'factures/modeles', d.modele), 'utf8').match(/FR\d{2}(?: ?[A-Z0-9]){23}/g) ?? []).map((i) => i.replace(/ /g, ''));
  const garage = await ligne('12');
  const pages = [await (await fetch(`${n8n.adresse}/webhook/suivi`)).text(), JSON.stringify(await n8n.tableau()), (await ouvrirConfirmation(n8n, garage.id, 'valider')).html].map((t) => t.replace(/\s/g, ''));
  noter('IBAN masqué partout, sauf les 4 derniers caractères', ibans.length === documents.filter((d) => d.attendu.iban_fin).length && ibans.every((i) => pages.every((t) => !t.includes(i) && !t.includes(i.slice(-5)))) && pages[0].includes(`••••${garage.iban_fin}`));
  noter('la page de suivi signale les échéances calculées', /calculée : 30 jours fin de mois/.test(await (await fetch(`${n8n.adresse}/webhook/suivi`)).text()));
  return essais;
}

async function testerLecture() {
  const texte = [];
  let conformes = 0, champs = 0, decisions = ['ÉCART  non exécuté'];
  const silencieuses = [], parSerie = { anciens: [0, 0], nouveaux: [0, 0], inedites: [0, 0] };
  const n8n = await n8nJetable('demo-factures-test', 5679);
  try {
    await n8n.demarrer();
    // Un par un : le doublon doit arriver après l'original, et les durées restent comparables.
    for (const doc of documents) {
      const debut = Date.now();
      let ecarts, ligne;
      try {
        ligne = await n8n.deposer(doc.fichier);
        const r = comparer(doc, ligne);
        ecarts = r.ecarts; champs += r.champsJustes;
        if (r.silencieuse) silencieuses.push(doc.fichier);
      } catch (e) { ecarts = [`erreur : ${e.message}`]; }
      const serie = parSerie[doc.serie ? 'inedites' : doc.modele ? 'nouveaux' : 'anciens'];
      serie[1]++;
      if (!ecarts.length) { conformes++; serie[0]++; }
      const duree = ((Date.now() - debut) / 1000).toFixed(1);
      texte.push(`${ecarts.length ? 'ÉCART ' : 'OK    '} ${doc.fichier} (${duree} s)`, `       cas    : ${doc.cas}`,
        `       obtenu : ${ligne ? ligne.statut + (ligne.motif ? `, ${ligne.motif}` : '') : 'rien'}${ligne?.alerte ? ' [ALERTE échéance]' : ''}`,
        ...ecarts.map((x) => `       >> ${x}`));
      console.log(texte.slice(-3 - ecarts.length).join('\n'));
      if (doc.puis === 'valider' && ligne) { // un humain valide : c'est ainsi, et seulement ainsi, qu'un IBAN est appris
        const code = await envoyer(n8n, { ...(await ouvrirConfirmation(n8n, ligne.id, 'valider')).champs, confirme: 'oui' });
        texte.push(`       puis   : validation dans la page de suivi (HTTP ${code})`);
      }
    }
    decisions = await testerDecisions(n8n);
  } catch (e) { texte.push(`ERREUR : ${e.message}`); } finally { await n8n.supprimer(); }
  const total = documents.length;
  const justes = decisions.filter((d) => d.startsWith('OK')).length;
  return { reussi: conformes === total && justes === decisions.length, texte, decisions, resume: [`Documents conformes : ${conformes} sur ${total}`,
    `  dont les 10 premiers : ${parSerie.anciens.join(' sur ')} ; les 10 mises en page suivantes : ${parSerie.nouveaux.join(' sur ')} ; les 5 dernières (21 à 25) : ${parSerie.inedites.join(' sur ')}`,
    `Champs exacts : ${champs} sur ${total * NB_CHAMPS} (un champ absent du PDF, ou d'un document refusé, doit rester vide)`,
    `Erreurs silencieuses (valeur fausse, sans statut « à vérifier ») : ${silencieuses.length}${silencieuses.length ? `, ${silencieuses.join(', ')}` : ''}`,
    `Valider et rejeter : ${justes} sur ${decisions.length}`] };
}

async function testerPanne() {
  const texte = [];
  const fichier = '02-electricite-fauxbourg.pdf';
  let reussi = false;
  const n8n = await n8nJetable('demo-factures-panne', 5680);
  try {
    await n8n.demarrer('127.0.0.1'); // Ollama est introuvable depuis ce n8n
    const pendant = await n8n.deposer(fichier);
    const copies = readdirSync(n8n.depots).filter((f) => f.endsWith('.pdf')).length;
    texte.push(`Pendant la panne : ${pendant.statut}, ${pendant.motif}`, `PDF conservés sur le disque : ${copies} sur 1`);
    await n8n.redemarrer(); // Ollama redevient joignable, le tableau est gardé
    const debut = Date.now();
    const apres = await attendre(async () => (await n8n.tableau()).find((l) => l.fichier === fichier && l.statut !== EN_ATTENTE), 170, 'reprise automatique');
    const { ecarts } = comparer(documents.find((d) => d.fichier === fichier), apres);
    texte.push(`Après la panne : ${apres.statut}, relue sans intervention en ${((Date.now() - debut) / 1000).toFixed(0)} s`, ...ecarts.map((x) => `>> ${x}`));
    reussi = pendant.statut === EN_ATTENTE && copies === 1 && !ecarts.length;
  } catch (e) { texte.push(`ERREUR : ${e.message}`); } finally { await n8n.supprimer(); }
  return { reussi, texte };
}

const modele = JSON.stringify(workflow).match(/ministral[\w.:-]*/)?.[0] ?? 'inconnu';
const ollama = await fetch('http://localhost:11434/api/version').then((r) => r.json()).then((r) => r.version).catch(() => 'injoignable');
const n8nVersion = readFileSync(join(racine, 'docker-compose.yml'), 'utf8').match(/n8n:([\d.]+)/)[1];
const gardeFous = testerGardeFous(workflow);
const debut = Date.now();
const [lecture, panne] = await Promise.all([testerLecture(), testerPanne()]);
const rapport = ['RÉSULTATS DES TESTS', 'Fichier écrit par « npm run test ». Ne pas modifier à la main.', '',
  `Exécuté le ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}, en ${Math.round((Date.now() - debut) / 1000)} s`,
  `n8n ${n8nVersion}, Ollama ${ollama}, modèle ${modele}`, `Date simulée pour les alertes : ${date_reference}`, '',
  ...lecture.resume, gardeFous.resume, `Panne d'Ollama : ${panne.reussi ? 'OK' : 'ÉCHEC'}`, '',
  `--- LES ${documents.length} DOCUMENTS ---`, ...lecture.texte, '', "--- PANNE D'OLLAMA ---", ...panne.texte, '',
  '--- VALIDER ET REJETER, DANS LA VRAIE PAGE ---', ...lecture.decisions, '',
  '--- GARDE-FOUS (fausses réponses du modèle, sans appel à Ollama) ---', ...gardeFous.texte, ''].join('\n');
mkdirSync(join(racine, 'docs'), { recursive: true });
writeFileSync(join(racine, 'docs/resultats.txt'), rapport);
console.log(`\n${[...lecture.resume, gardeFous.resume, ...gardeFous.texte, ...lecture.decisions, ...panne.texte].join('\n')}\n\nÉcrit dans docs/resultats.txt`);
process.exitCode = lecture.reussi && panne.reussi && gardeFous.reussi ? 0 : 1;
