'use strict';
// Un nom lisible pour reconnaître un appareil connecté : « Chrome · Android »
function nomAppareil() {
  const u = navigator.userAgent, a = (l) => (l.find(([re]) => re.test(u)) || [])[1];
  return [a([[/Edg\//, 'Edge'], [/OPR\//, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]),
    a([[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac/, 'Mac ou iPad'], [/Linux/, 'Linux']])].filter(Boolean).join(' · ') || 'Appareil';
}
// Dialogues communs. Les textes saisis par le garage ne passent jamais par innerHTML.
const GarageUI = (() => {
  function creer(tag, texte, classe) {
    const n = document.createElement(tag);
    if (texte !== undefined) n.textContent = texte;
    if (classe) n.className = classe;
    return n;
  }
  function fenetre(titre, contenu, choix = [], retour = 'Fermer') {
    const d = creer('dialog',undefined,'mgp-dialogue');
    if (document.documentElement.classList.contains('verrouille')) {
      if (typeof contenu !== 'string') return Promise.resolve(null);
      d.classList.add('mgp-verrou');
    }
    d.setAttribute('aria-label',titre);
    const tete = creer('div',undefined,'mgp-entete');
    tete.append(creer('small','MYGARAGE PRO'),creer('h2',titre));
    const corps = creer('div',undefined,'mgp-contenu');
    corps.append(typeof contenu === 'string' ? creer('p',contenu) : contenu);
    const bas = creer('div',undefined,'mgp-bas');
    let resultat = null;
    const bouton = (libelle,valeur,classe) => {
      const b = creer('button',libelle,'btn '+classe);
      b.type = 'button';
      b.addEventListener('click',()=>{ resultat = valeur; d.close(); });
      return b;
    };
    const quitter = bouton(retour,null,choix.length ? '' : 'primaire');
    quitter.autofocus = true;
    bas.append(quitter);
    for (const [label,valeur,style] of choix) bas.append(bouton(label,valeur,style || 'primaire'));
    d.append(tete,corps,bas);
    document.body.append(d);
    return new Promise(resolve=>{
      d.addEventListener('close',()=>{d.remove();resolve(resultat);},{once:true});
      d.showModal();
    });
  }
  function confirmer(message) {
    const action = /^Supprimer/.test(message) ? 'Supprimer' :
      /^Valider/.test(message) ? 'Valider la facture' :
      /^Déconnecter/.test(message) ? 'Déconnecter' :
      /^Remettre/.test(message) ? 'Réinitialiser' :
      /^Annuler/.test(message) ? 'Annuler ce véhicule' : / revient en stock/.test(message) ? 'Remettre en vente' :
      /^Ce numéro/.test(message) ? 'Ajouter quand même' :
      /^Fusion/.test(message) ? 'Fusionner' : /^Remplacement/.test(message) ? 'Remplacer' : 'Continuer';
    const risque = ['Supprimer','Remplacer','Réinitialiser'].includes(action);
    return fenetre(risque ? 'Confirmer cette action' : 'Avant de continuer',message,[[action,true,risque?'mgp-danger':'primaire']],'Annuler');
  }
  function informer(message) {
    return fenetre(/impossible|erreur|échoué|non confirmée|interrompue/i.test(message) ? 'Opération interrompue' : 'Information',message);
  }
  async function choisir(titre, options) {
    const liste = creer('div',undefined,'mgp-choix');
    let valeur = null;
    options.forEach(([libelle,description,code])=>{
      const b = creer('button');
      b.type='button';
      b.append(creer('strong',libelle),creer('span',description));
      b.onclick = ()=>{valeur=code;b.closest('dialog').close();};
      liste.append(b);
    });
    await fenetre(titre,liste,[],'Annuler');
    return valeur;
  }
  return {creer,fenetre,confirmer,informer,choisir};
})();

// Historique local. Une clé de profil par journal, sans copie des montants ni des notes.
const HistoriqueGarage = (() => {
  const familles = {
    'eas-clients-v1':'Client','eas-clients-test':'Client',
    'eas-vehicules-v1':'Véhicule','eas-vehicules-test':'Véhicule',
    'eas-depenses':'Dépense','eas-depenses-test':'Dépense',
    'eas-societe':'Société','eas-societe-test':'Société'
  };
  function comparer(cle,avant,apres,auteur) {
    const type = familles[cle];
    if (!type || avant === apres) return [];
    const liste = texte => {
      if (!texte) return [];
      const data = JSON.parse(texte);
      return type === 'Société' ? [{...data,id:'societe'}] : data;
    };
    const anciens = new Map(liste(avant).map(x=>[x.id,x]));
    const actions = [], date = new Date().toISOString();
    function noter(fiche,action) {
      const designation = type==='Client' ? [fiche.nom,fiche.prenom] :
        type==='Véhicule' ? [fiche.marque,fiche.modele,fiche.immat] :
        type==='Société' ? [fiche.nom] : [fiche.categorie,fiche.date];
      actions.push({date,auteur,type,action,id:fiche.id,nom:designation.filter(Boolean).join(' ').slice(0,100)});
    }
    for (const x of liste(apres)) {
      const y = anciens.get(x.id);
      anciens.delete(x.id);
      if (!y) noter(x,'Création');
      else if (JSON.stringify(x)!==JSON.stringify(y)) {
        const diff = [...new Set([...Object.keys(x),...Object.keys(y)])].filter(k=>JSON.stringify(y[k])!==JSON.stringify(x[k]));
        if (!diff.length) continue;
        if (diff.every(k=>k==='numPolice' || k==='police')) continue;
        noter(x,!y.avoir && x.avoir ? 'Avoir total' : !y.factureNo && x.factureNo ? 'Facturation' : y.avoir && !x.avoir ? 'Remise en vente' : diff.includes('statut') ? 'Changement de statut' : 'Modification');
      }
    }
    for (const x of anciens.values()) noter(x,'Suppression');
    if (actions.length>100) return [{date,auteur,type,nom:actions.length+' fiches',action:'Traitement groupé'}];
    return actions.reverse();
  }
  return {comparer,familles};
})();
