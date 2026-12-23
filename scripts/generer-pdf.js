// Fabrique les 20 PDF fictifs à partir de factures/donnees.json et de factures/modeles.
// « npm run pdf » les refait tous ; « npm run pdf -- 11 16 » ne refait que ces numéros.
// Chaque document est une page HTML imprimée en PDF par Microsoft Edge (aucune dépendance npm).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const racine = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dossier = join(racine, 'factures');
const edge = [
  process.env.NAVIGATEUR,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find((chemin) => chemin && existsSync(chemin));
if (!edge) {
  console.error('Edge introuvable. Indique un navigateur Chromium dans la variable NAVIGATEUR.');
  process.exit(1);
}

const styles = {
  classique: 'body{font-family:Georgia,serif} h1{text-align:right;color:#23395b} th{background:#23395b;color:#fff}',
  moderne: 'body{font-family:"Segoe UI",sans-serif} h1{color:#0f766e;border-bottom:4px solid #0f766e} th{color:#0f766e;border-bottom:2px solid #0f766e}',
  compact: 'body{font-family:Consolas,monospace;font-size:12px} h1{font-size:20px} th{border-top:1px dashed #555;border-bottom:1px dashed #555}',
};

const echapper = (texte) => String(texte).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const ligne = (libelle, valeur) => (valeur ? `<div>${libelle} : <b>${echapper(valeur)}</b></div>` : '');

function page({ imprime: d, style }) {
  const rangees = (liste) => liste.map(([a, b]) => `<tr><td>${echapper(a)}</td><td class="n">${echapper(b)}</td></tr>`).join('');
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><title>${echapper(d.titre)}</title><style>
    @page{size:A4;margin:18mm} body{font-size:14px;color:#222;line-height:1.5}
    table{width:100%;border-collapse:collapse;margin-top:28px} th,td{padding:8px;text-align:left} .n{text-align:right}
    .totaux{width:55%;margin-left:auto} .ttc td{font-weight:bold;border-top:2px solid #222}
    .bloc{margin-top:24px} footer{margin-top:60px;font-size:11px;color:#777} ${styles[style]}</style>
    <div><b>${echapper(d.fournisseur)}</b><br>1 rue de l'Exemple, 00000 Ville-Fictive<br>SIRET 000 000 000 00000</div>
    <h1>${echapper(d.titre)}</h1>
    ${ligne('Numéro', d.numero)}${ligne('Date', d.date)}${ligne("Date d'échéance", d.echeance)}${ligne("Valable jusqu'au", d.validite)}
    <div class="bloc">Client : Atelier Démo SARL<br>2 avenue de l'Essai, 00000 Ville-Fictive</div>
    <table><tr><th>Désignation</th><th class="n">Montant HT</th></tr>${rangees(d.lignes)}</table>
    <table class="totaux">${rangees([['Total HT', d.ht], ...d.taxes])}
    <tr class="ttc"><td>Total TTC</td><td class="n">${echapper(d.ttc)}</td></tr></table>
    <footer>Document fictif créé pour une démonstration. Aucune société réelle.</footer></html>`;
}

const { documents } = JSON.parse(readFileSync(join(dossier, 'donnees.json'), 'utf8'));
const choix = process.argv.slice(2);
const temporaire = mkdtempSync(join(tmpdir(), 'factures-'));
try {
  const imprimer = (args) => execFileSync(edge, ['--headless', '--disable-gpu', `--user-data-dir=${join(temporaire, 'profil')}`, ...args], { stdio: 'ignore', timeout: 60000 });
  for (const doc of documents.filter((d) => !choix.length || choix.some((n) => d.fichier.startsWith(n)))) {
    const html = join(temporaire, 'page.html');
    const pdf = join(dossier, doc.fichier);
    const debut = Date.now();
    writeFileSync(html, doc.modele ? readFileSync(join(dossier, 'modeles', doc.modele), 'utf8') : page(doc));
    if (doc.scan) { // un scan n'est qu'une image, un peu de travers et sans texte
      imprimer(['--window-size=794,1123', '--hide-scrollbars', `--screenshot=${join(temporaire, 'scan.png')}`, pathToFileURL(html).href]);
      writeFileSync(html, '<style>@page{size:A4;margin:0}html,body{margin:0;height:295mm;overflow:hidden;background:#ddd}img{width:100%;transform:rotate(-1.2deg);filter:grayscale(1) contrast(.85)}</style><img src="scan.png">');
    }
    imprimer(['--no-pdf-header-footer', `--print-to-pdf=${pdf}`, pathToFileURL(html).href]);
    if (!existsSync(pdf) || statSync(pdf).mtimeMs < debut - 2000) throw new Error(`PDF non créé : ${doc.fichier}`);
    console.log(`${doc.fichier}  (${doc.cas})`);
  }
} finally {
  rmSync(temporaire, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
