'use strict';
const Dossiers = (() => {
  const {creer,fenetre,informer,confirmer} = GarageUI;
  const types = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};
  function verifier(piece) {
    const {type,url,nom} = piece;
    if (!Object.hasOwn(types,type) || typeof nom!=='string' || typeof url!=='string' ||
      !url.startsWith('data:'+type+';base64,') || url.length>17*1024*1024) throw Error('format');
    const debut = atob(url.split(',')[1].slice(0,20));
    if (!(type==='application/pdf' && debut.startsWith('%PDF-') ||
      type==='image/jpeg' && debut.startsWith('\xff\xd8\xff') ||
      type==='image/png' && debut.startsWith('\x89PNG\r\n\x1a\n') ||
      type==='image/webp' && debut.startsWith('RIFF') && debut.slice(8,12)==='WEBP')) throw Error('format');
    return piece;
  }
  // Les photos de téléphone font souvent 4 à 8 Mo : 2 000 px de côté suffisent pour relire un document.
  async function reduirePhoto(blob) {
    if (!types[blob.type] || !blob.type.startsWith('image/') || blob.size<600*1024) return blob;
    try {
      const img=await createImageBitmap(blob,{imageOrientation:'from-image'});
      const k=Math.min(1,2000/Math.max(img.width,img.height));
      const c=Object.assign(document.createElement('canvas'),{width:Math.round(img.width*k),height:Math.round(img.height*k)});
      const g=c.getContext('2d');
      g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
      img.close();
      const petit=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.85));
      return petit && petit.size<blob.size ? petit : blob;
    } catch { return blob; }
  }
  async function pieceDe(blob,nom,ref='') {
    if (!ref) blob=await reduirePhoto(blob);
    if (blob.size>12*1024*1024) throw Error('taille');
    const url = await new Promise((ok,ko)=>{
      const r=new FileReader(); r.onload=()=>ok(r.result); r.onerror=()=>ko(r.error); r.readAsDataURL(blob);
    });
    return verifier({id:idNouveau(),date:new Date().toISOString(),nom,type:blob.type,url,ref});
  }
  function erreur(e) {
    return informer(e.message==='format' ? 'Fichier non reconnu. Utilisez un PDF ou une image JPEG, PNG ou WebP.' :
      e.message==='taille' ? 'Le dossier est trop volumineux. Maximum 12 Mo par fichier et environ 48 Mo par véhicule.' :
      'Impossible d’accéder aux pièces sur cet appareil. Vérifiez le stockage et conservez vos originaux.');
  }
  function enregistrer(piece) {
    verifier(piece);
    const a=creer('a');
    a.href=piece.url;
    a.download=piece.nom.replace(/\.[^.]*$/,'').replace(/[^a-zA-Z0-9À-ÿ _-]/g,'_').slice(0,100)+'.'+types[piece.type];
    document.body.append(a);a.click();a.remove();
  }
  async function ouvrir(v) {
    if (!COFFRE.proprio() || !v) return;

    const id=v.id, corps=creer('div'), liste=creer('div',undefined,'pieces-liste');
    const actions=creer('div',undefined,'pieces-actions');
    const input=creer('input'), reprise=creer('input');
    input.type=reprise.type='file';input.multiple=true;
    input.accept=Object.keys(types).join(',');reprise.accept='.json';
    input.hidden=reprise.hidden=true;
    function bouton(txt,fn) {
      const b=creer('button',txt,'btn');b.type='button';
      b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){await erreur(e);}finally{b.disabled=false;}};
      return b;
    }
    const note=creer('p',(MODE_TEST ? 'Démo sans chiffrement. Utilisez uniquement des fichiers fictifs. ' : '')+'Réservé au propriétaire. Fichiers locaux, hors synchronisation et sauvegarde des fiches. Exportez ce dossier séparément. Les grandes photos sont réduites automatiquement. 12 Mo par fichier, environ 48 Mo au total.','note');
    const etat=creer('p','Lecture…','note');etat.setAttribute('role','status');
    async function afficher() {
      const pieces=await COFFRE.lireDossier(id);
      liste.replaceChildren();
      etat.textContent=pieces.length ? pieces.length+' fichier(s)' : 'Aucun fichier pour ce véhicule.';
      for (const p of pieces) {
        const article=creer('article',undefined,'piece-auto');
        if (p.type.startsWith('image/')) {
          const image=creer('img');image.alt=p.nom;image.loading='lazy';image.src=p.url;article.append(image);
        }
        article.append(creer('strong',p.nom),creer('small',(p.ref?'Archive PDF · ':'')+dateHeureFr(p.date)));
        const boutons=creer('div',undefined,'pieces-actions');
        boutons.append(bouton('Télécharger',()=>enregistrer(p)));
        if (!p.ref && !lectureSeule()) boutons.append(bouton('Retirer',async()=>{
          if (!await confirmer('Supprimer définitivement la pièce '+p.nom+' de cet appareil ?')) return;
          await COFFRE.modifierDossier(id,l=>l.filter(x=>x.id!==p.id || x.ref));
          await afficher();
        }));
        article.append(boutons);liste.append(article);
      }
    }
    async function ajouter(pieces) {
      await COFFRE.modifierDossier(id,l=>{
        const resultat=[...l];
        for (const p of pieces) {
          verifier(p);
          if (!resultat.some(x=>x.url===p.url || (p.ref && x.ref===p.ref))) resultat.push(p);
        }
        return resultat;
      });
      await afficher();
    }
    input.onchange=async()=>{
      try {
        const fichiers=[...input.files];
        if (fichiers.reduce((a,f)=>a+f.size,0)>200*1024*1024) throw Error('taille');
        etat.textContent='Enregistrement…';
        const pieces=[];
        for (const f of fichiers) pieces.push(await pieceDe(f,f.name)); // une par une : moins de mémoire sur téléphone
        await ajouter(pieces);
      } catch(e) {etat.textContent='Ajout interrompu.';await erreur(e);}
      finally {input.value='';}
    };
    reprise.onchange=async()=>{
      const f=reprise.files[0];reprise.value='';if(!f)return;
      try {
        if(f.size>100*1024*1024)throw Error('taille');
        const sauvegarde=JSON.parse(await f.text());
        const d=await COFFRE.ouvrirSauvegarde(sauvegarde);
        if(!d)return;
        if(d.application!=='mgp-pieces' || d.vehicule!==id || !Array.isArray(d.pieces) || d.test!==MODE_TEST)
          return informer('Sélectionnez le dossier exporté pour ce véhicule et ce mode.');
        if(!MODE_TEST && !sauvegarde.protegee) return informer('Une sauvegarde chiffrée est nécessaire.');
        if(await confirmer('Ajouter les pièces manquantes de cette sauvegarde sans remplacer les fichiers existants ?'))
          await ajouter(d.pieces.map(p=>({...p,id:idNouveau()})));
      }catch(e){await erreur(e);}
    };
    if (!lectureSeule()) actions.append(bouton('Ajouter des fichiers',()=>input.click()),bouton('Importer le dossier',()=>reprise.click()));
    actions.append(bouton('Exporter le dossier',async()=>{
      const pieces=await COFFRE.lireDossier(id);
      if(!pieces.length)return informer('Aucun fichier à exporter.');
      const contenu=JSON.stringify({application:'mgp-pieces',vehicule:id,test:MODE_TEST,pieces});
      telecharger('pieces-'+id+'-'+aujourdhui()+'.json',await COFFRE.protegerSauvegarde(contenu),'application/json');
    }));
    corps.append(note,actions,input,reprise,etat,liste);
    try {await afficher();}catch(e){return erreur(e);}
    await fenetre('Dossier · '+titreVehicule(v),corps);
  }
  let generation = 0;
  async function archiver(v,ref,html) {
    const version = generation;
    if (!COFFRE.proprio() || !ref) return;
    if (typeof indexedDB==='undefined') {
      $('#etatArchive').textContent='Stockage local indisponible. Téléchargez le PDF depuis l’aperçu.';
      return;
    }
    try {
      if (!(await COFFRE.lireDossier(v.id)).some(x=>x.ref===ref)) {
        const pdf=await creerPdf(html);
        const piece=await pieceDe(pdf,ref+'.pdf',ref);
        if(version!==generation) return;
        await COFFRE.modifierDossier(v.id,l=>l.some(x=>x.ref===ref)?l:[piece,...l]);
      }
      if(vehiculeDoc()?.id===v.id) $('#etatArchive').textContent=ref+' · PDF conservé dans le dossier local.';
    }catch{
      if(vehiculeDoc()?.id===v.id) $('#etatArchive').textContent=ref+' · PDF non archivé. Téléchargez une copie et rouvrez le document pour réessayer.';
    }
  }
  $('#piecesVehicule').onclick=()=>ouvrir(vehicules.find(x=>x.id===enEditionV));
  $('#piecesDocuments').onclick=()=>ouvrir(vehiculeDoc());
  return {ouvrir,archiver,verifier,arreter:()=>{generation++;}};
})();
