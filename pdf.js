'use strict';
/* Elite Autos Signature – fabrication d'un vrai fichier PDF, sans bibliothèque ni Internet.
   Le document HTML est dessiné page par page (image haute définition), puis assemblé en PDF A4.
   Les coupures de page tombent entre deux lignes de tableau ou deux paragraphes, jamais au milieu. */

const MM_PX = 96 / 25.4; // pixels CSS par millimètre
const MM_PT = 72 / 25.4; // points PDF par millimètre
const ECHELLE_PDF = 2.2; // finesse du rendu (≈ 200 points par pouce)

async function imageEnDataUrl(src) {
  if (src.startsWith('data:image/')) return src;
  const r = await fetch(src);
  if (!r.ok) throw Error('image');
  const b = await r.blob();
  return new Promise((ok,ko) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ko(Error('image')); fr.readAsDataURL(b); });
}
function styleDeLaPage() {
  return Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('\n');
}

// Points où l'on peut couper sans trancher une ligne : haut de chaque ligne, titre, paragraphe, bloc…
function pointsDeCoupe(conteneur) {
  const haut = conteneur.getBoundingClientRect().top;
  const pts = new Set([0, Math.ceil(conteneur.scrollHeight)]);
  conteneur.querySelectorAll('tr, h1, h2, p, li, .entete, .deux, .signatures, .cerfa-page, table, ul').forEach((el) => {
    pts.add(Math.floor(el.getBoundingClientRect().top - haut));
  });
  // Ne pas laisser un titre seul en bas de page : on coupe avant le titre plutôt qu'après
  conteneur.querySelectorAll('h1,h2').forEach(titre=>{
    const suivant = titre.nextElementSibling;
    if (!suivant) return;
    const debut = Math.floor(titre.getBoundingClientRect().top-haut);
    const premier = suivant.querySelector('tr') || suivant;
    const fin = Math.floor(premier.getBoundingClientRect().top-haut);
    for (const point of pts) if (point>debut && point<=fin) pts.delete(point);
  });
  // Un total reste avec la ligne précédente.
  conteneur.querySelectorAll('tr.total').forEach(ligne=>{
    if (ligne.previousElementSibling) pts.delete(Math.floor(ligne.getBoundingClientRect().top-haut));
  });
  return [...pts].sort((a, b) => a - b);
}
function decouper(points, hauteurPage, total) {
  const pages = [];
  let y = 0;
  while (y < total - 2) {
    const limite = y + hauteurPage;
    let fin = Math.max(...points.filter((p) => p > y + 20 && p <= limite), -1);
    if (fin <= y) fin = Math.min(limite, total); // bloc plus haut qu'une page : on coupe net
    pages.push([y, fin]);
    y = fin;
  }
  return pages;
}

function jpegDepuisCanvas(canvas) {
  return new Promise((ok,ko) => canvas.toBlob(b=>{
    if (!b) return ko(Error('memoire'));
    b.arrayBuffer().then(buffer=>ok(new Uint8Array(buffer)),ko);
  }, 'image/jpeg', 0.9));
}
// Assemble un PDF dont chaque page est une image JPEG pleine page
function assemblerPdf(pages, largeurPt, hauteurPt) {
  const enc = new TextEncoder();
  const morceaux = [];
  let taille = 0;
  const offsets = [];
  const ajouter = (x) => { const o = typeof x === 'string' ? enc.encode(x) : x; morceaux.push(o); taille += o.length; };
  const objet = (n, contenu, flux) => {
    offsets[n] = taille;
    ajouter(`${n} 0 obj\n${contenu}\n`);
    if (flux) { ajouter('stream\n'); ajouter(flux); ajouter('\nendstream\n'); }
    ajouter('endobj\n');
  };
  ajouter('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length;
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  objet(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objet(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
  pages.forEach((p, i) => {
    const page = 3 + i * 3; const img = page + 1; const cont = page + 2;
    objet(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${largeurPt.toFixed(2)} ${hauteurPt.toFixed(2)}] /Resources << /XObject << /Im ${img} 0 R >> >> /Contents ${cont} 0 R >>`);
    objet(img, `<< /Type /XObject /Subtype /Image /Width ${p.largeur} /Height ${p.hauteur} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
    const dessin = enc.encode(`q ${largeurPt.toFixed(2)} 0 0 ${hauteurPt.toFixed(2)} 0 0 cm /Im Do Q`);
    objet(cont, `<< /Length ${dessin.length} >>`, dessin);
  });
  const total = 3 + n * 3;
  const debutXref = taille;
  ajouter(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let i = 1; i < total; i++) ajouter(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  ajouter(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${debutXref}\n%%EOF`);
  return new Blob(morceaux, { type: 'application/pdf' });
}

async function creerPdf(html, paysage = false) {
  const cerfa = html.includes('cerfa-page');
  const pageL = paysage ? 297 : 210; const pageH = paysage ? 210 : 297;
  const marge = cerfa ? 0 : 12;
  const largeurPx = Math.round((pageL - 2 * marge) * MM_PX);
  const hauteurPx = (pageH - 2 * marge) * MM_PX;

  // 1. Mise en page hors écran, à la largeur exacte de la feuille, pour mesurer
  const zone = document.createElement('div');
  zone.className = 'pdf-rendu';
  zone.style.cssText = `position:fixed;left:-20000px;top:0;width:${largeurPx}px;background:#fff;`;
  zone.innerHTML = html;
  document.body.appendChild(zone);
  try {
    zone.querySelectorAll('.cerfa-page').forEach((c) => { c.style.margin = '0'; c.style.boxShadow = 'none'; });
    for (const img of zone.querySelectorAll('img')) img.src = await imageEnDataUrl(img.getAttribute('src'));
    await Promise.all([...zone.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((ok) => { img.onload = img.onerror = ok; }))));
    if (document.fonts) await document.fonts.ready;
    const total = Math.ceil(zone.scrollHeight);
    const tranches = decouper(pointsDeCoupe(zone), hauteurPx, total);

    // 2. Le document devient une image vectorielle (SVG), avec les styles de l'appli
    const copie = document.createElement('div');
    copie.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    copie.className = 'pdf-rendu';
    copie.style.cssText = `width:${largeurPx}px;background:#fff;`;
    const style = document.createElement('style');
    style.textContent = styleDeLaPage();
    copie.appendChild(style);
    copie.insertAdjacentHTML('beforeend', zone.innerHTML);
    const xhtml = new XMLSerializer().serializeToString(copie);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${largeurPx}" height="${total}"><foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
    const image = new Image();
    await new Promise((ok, ko) => { image.onload = ok; image.onerror = () => ko(new Error('rendu')); image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });

    // 3. Une image JPEG par page A4
    const pageLpx = Math.round(pageL * MM_PX * ECHELLE_PDF); const pageHpx = Math.round(pageH * MM_PX * ECHELLE_PDF);
    const pages = [];
    for (const [y0, y1] of tranches) {
      const c = document.createElement('canvas');
      c.width = pageLpx; c.height = pageHpx;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      const m = marge * MM_PX * ECHELLE_PDF;
      ctx.drawImage(image, 0, y0, largeurPx, y1 - y0, m, m, largeurPx * ECHELLE_PDF, (y1 - y0) * ECHELLE_PDF);
      if (!cerfa && tranches.length > 1) { // numéro de page en bas
        ctx.fillStyle = '#777'; ctx.font = `${Math.round(9 * ECHELLE_PDF)}px Segoe UI, Arial`; ctx.textAlign = 'right';
        const reference = zone.querySelector('.entete .meta b')?.textContent;
        if (reference) {
          ctx.textAlign = 'left';
          ctx.fillText(reference,m,c.height-m/2.5,c.width*0.68);
          ctx.textAlign = 'right';
        }
        ctx.fillText(`Page ${pages.length + 1} / ${tranches.length}`, c.width - m, c.height - m / 2.5);
      }
      pages.push({ largeur: c.width, hauteur: c.height, jpeg: await jpegDepuisCanvas(c) });
    }
    return assemblerPdf(pages, pageL * MM_PT, pageH * MM_PT);
  } finally {
    zone.remove();
  }
}

function nomFichierPdf(titre) {
  return titre.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) + '.pdf';
}
async function telechargerPdf(titre, html, paysage) {
  const b = $('#btnPdf');
  const libelle = b.innerHTML;
  b.disabled = true; b.innerHTML = ic('hourglass') + ' Création du PDF…';
  try {
    const blob = await creerPdf(html, paysage);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nomFichierPdf(titre);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('PDF téléchargé : ' + a.download);
  } catch (e) {
    GarageUI.informer((e.message==='memoire' ? 'Mémoire insuffisante. Fermez les autres onglets et réessayez.' :
      e.message==='image' ? 'Une image du document ne se charge pas. Vérifiez le logo et les fichiers du formulaire.' :
      'Le navigateur n’a pas pu générer le PDF.') + ' Vous pouvez aussi choisir « Imprimer », puis « Enregistrer au format PDF ».');
  } finally {
    b.disabled = false; b.innerHTML = libelle;
  }
}
