'use strict';
(() => {
  if (!COFFRE.proprio()) return;
  const {creer,fenetre} = GarageUI;
  const guide = $('#guideDepart');
  const cle = CLE + '-guide-ferme';
  function actualiser() {
    guide.hidden = !!localStorage.getItem(cle) || (MODE_TEST && !guide.dataset.demande) || lectureSeule();
    if (guide.hidden) return;
    const etapes = [
      ['Renseigner le garage',societe.nom && societe.adresse && societe.siret,ouvrirSociete],
      ['Ajouter un client',clients.length,()=>ouvrirFiche(null)],
      ['Ajouter un véhicule',vehicules.length,()=>ouvrirVehicule(null)],
      ['Faire une sauvegarde',localStorage.getItem(CLE+'-derniere-sauvegarde'),()=>$('#mSauvegarder').click()]
    ];
    const faits = etapes.filter(e=>e[1]).length;
    const bloc = creer('div',undefined,'mgp-etapes');
    const titre = creer('h3',faits===4 ? 'Votre garage est prêt' : 'Premiers pas');
    titre.append(creer('small',faits+' / 4'));
    const masquer = creer('button','Masquer','btn');
    masquer.type='button';
    masquer.onclick=()=>{localStorage.setItem(cle,'1');guide.hidden=true;};
    const ligne = creer('div',undefined,'mgp-ligne');
    ligne.append(titre,masquer);
    for (const [label,fait,action] of etapes) {
      const b = creer('button',label);
      b.type='button'; b.className=fait?'fait':'';
      b.prepend(creer('span',fait?'✓':String(bloc.children.length+1)));
      b.setAttribute('aria-label',label+(fait?' · terminé':''));
      b.onclick=action;
      bloc.append(b);
    }
    const note = creer('p',MODE_TEST ? 'Mode test · Utilisez uniquement des données fictives.' : 'Vous avez déjà un fichier clients ?','note');
    if (!MODE_TEST) {
      const importer=creer('button','Importer un fichier Excel ou CSV','mgp-lien');
      importer.onclick=()=>$('#mImporter').click();
      note.append(' ',importer);
    }
    guide.replaceChildren(ligne,bloc,note);
  }
  $('#mGuide').onclick=()=>{
    $('#dlgMenu').close();
    if (lectureSeule()) return GarageUI.informer('Activez votre abonnement pour commencer la configuration du garage.');
    localStorage.removeItem(cle);
    guide.dataset.demande='1';
    changerVue('aujourdhui');
    actualiser();
    guide.scrollIntoView({block:'center'});
    // Ouvrir la première fiche manquante sans déclencher un téléchargement.
    if (!MODE_TEST) {
      if (!societe.nom || !societe.siret || !societe.adresse) ouvrirSociete();
      else if (!clients.length) ouvrirFiche(null);
      else if (!vehicules.length) ouvrirVehicule(null);
    }
  };
  window.addEventListener('mgp-pret',actualiser);
  window.addEventListener('mgp-sauvegarde',actualiser);
  document.addEventListener('close',()=>queueMicrotask(actualiser),true);
  $('#mHistorique').onclick=async()=>{
    if (!COFFRE.proprio()) return;
    if (!MODE_TEST && !COFFRE.actif()) return GarageUI.informer('Le journal sera disponible après la création du coffre.');
    let lignes;
    try { lignes = await COFFRE.historique(); }
    catch { return GarageUI.informer('Impossible de lire le journal sur cet appareil. Fermez puis rouvrez le coffre pour réessayer.'); }
    if (document.documentElement.classList.contains('verrouille')) return;
    const bloc=creer('div'), liste=creer('div',undefined,'mgp-journal');
    const filtre=creer('input');
    filtre.type='search'; filtre.placeholder='Nom, employé, véhicule ou action';
    filtre.setAttribute('aria-label','Rechercher dans le journal');
    const total=creer('p',undefined,'note');
    bloc.append(creer('p','Les 500 dernières actions de cet appareil. Les modifications reçues d’ailleurs sont indiquées comme synchronisées.','note'),filtre,total,liste);
    filtre.oninput=()=>{
      const q = sansAccent(filtre.value.trim());
      const visibles=lignes.filter(x=>sansAccent([x.nom,x.type,x.auteur,x.action,dateFr(x.date)].join(' ')).includes(q));
      total.textContent = visibles.length ? visibles.length+' résultat'+(visibles.length>1?'s':'') : q?'Aucun résultat.':'Les prochaines modifications apparaîtront ici.';
      liste.replaceChildren();
      for (const x of visibles) {
        const article=creer('article');
        article.append(creer('strong',x.nom || x.type),creer('span',x.type+' · '+x.action),
          creer('small',x.auteur+' · '+dateHeureFr(x.date)));
        liste.append(article);
      }
    };
    filtre.oninput();
    await fenetre('Historique des actions',bloc);
  };
})();
