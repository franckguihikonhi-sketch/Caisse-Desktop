'use strict';

/*
 * Cuisine. Ecran reserve au mode restaurant.
 *
 * Un plat ne se stocke pas : le poisson braise n'existe pas avant la
 * commande. Ce que le maquis achete et compte, ce sont les MATIERES -
 * poissons, pondeuses, escargots, cabri, attieke, huile.
 *
 * L'ecran a donc deux volets :
 *  - « Matieres » : ce qu'il y a au magasin, ce qui est fini, ce que vaut
 *    la reserve. C'est ici qu'on saisit le marche du matin.
 *  - « Fiches des plats » : ce qu'une portion consomme. C'est cette fiche
 *    qui fait baisser la matiere toute seule a chaque vente, et qui donne
 *    enfin la vraie marge d'un plat.
 *
 * Les plats restent toujours vendables : la cuisine se depanne en cours de
 * soiree sans passer par la caisse, et une caisse qui refuse une commande
 * fait perdre un client.
 */

const Cuisine = {
  matieres: [],
  plats: [],
  unites: [],
  resume: null,
  volet: 'matieres',
  filtre: '',

  async activer() {
    const actions = $('#actions-vue');
    vider(actions);
    actions.append(
      creer('button', {
        classe: 'bouton', texte: 'Marche du jour',
        sur: { click: () => this.choisirPuisApprovisionner() },
      }),
      creer('button', {
        classe: 'bouton discret espace-gauche', texte: 'Nouvelle matiere',
        sur: { click: () => this.nouvelleMatiere() },
      }),
      creer('button', {
        classe: 'bouton discret espace-gauche', texte: 'Historique',
        sur: { click: () => this.ouvrirHistorique() },
      }),
      creer('button', {
        classe: 'bouton discret espace-gauche', texte: 'Actualiser',
        sur: { click: () => this.charger() },
      })
    );

    const recherche = $('#recherche-cuisine');
    if (recherche && !recherche.dataset.branche) {
      recherche.dataset.branche = 'oui';
      recherche.addEventListener('input', () => {
        this.filtre = recherche.value;
        this.afficherVolet();
      });
    }
    this.brancherVolets();
    await this.charger();
  },

  brancherVolets() {
    for (const bouton of $$('#onglets-cuisine [data-volet]')) {
      if (bouton.dataset.branche) continue;
      bouton.dataset.branche = 'oui';
      bouton.addEventListener('click', () => {
        this.volet = bouton.dataset.volet;
        this.afficher();
      });
    }
  },

  async charger() {
    try {
      const donnees = await appeler(window.caisse.cuisine.tableau());
      this.matieres = donnees.matieres ?? [];
      this.plats = donnees.plats ?? [];
      this.unites = donnees.unites ?? [];
      this.resume = donnees.resume ?? null;
    } catch (erreur) {
      this.matieres = [];
      this.plats = [];
      this.resume = null;
      annoncer(erreur.message, 'erreur');
    }
    this.afficher();
  },

  carte(titre, valeur, note = '', classe = '') {
    return creer('div', { classe: ('carte-appro ' + classe).trim() }, [
      creer('span', { classe: 'libelle-doux', texte: titre }),
      creer('strong', { texte: valeur }),
      note ? creer('small', { texte: note }) : creer('span'),
    ]);
  },

  afficher() {
    this.afficherResume();
    for (const bouton of $$('#onglets-cuisine [data-volet]')) {
      bouton.classList.toggle('actif', bouton.dataset.volet === this.volet);
    }
    this.afficherVolet();
  },

  afficherResume() {
    const zone = $('#resume-cuisine');
    if (!zone) return;
    vider(zone);
    const r = this.resume;
    if (!r) return;

    zone.append(
      this.carte('Matieres suivies', String(r.total), 'poissons, cabri, attieke...'),
      this.carte('Finies', String(r.epuisees), 'a racheter', r.epuisees > 0 ? 'alerte' : ''),
      this.carte('Bientot finies', String(r.bientot), 'sous le seuil', r.bientot > 0 ? 'attention' : ''),
      this.carte('Valeur du magasin', formater(r.valeurStock), 'matiere en reserve')
    );

    // Une matiere en negatif veut dire qu'on a servi plus que ce qui a ete
    // declare : un achat n'a pas ete saisi. On le dit, sans accuser personne.
    if (r.manquantes > 0) {
      zone.append(creer('p', {
        classe: 'message erreur visible',
        texte: r.manquantes + ' matiere(s) en manquant : il en est sorti plus qu il n en est entre. '
          + 'Un achat n a sans doute pas ete saisi. Corrigez avec « Compter ».',
      }));
    }
    // Un plat sans fiche ne fait rien baisser. C'est la seule chose qui
    // empeche l'ecran de dire la verite : on la met en evidence.
    if (r.platsSansFiche > 0) {
      zone.append(creer('p', {
        classe: 'message attention visible',
        texte: r.platsSansFiche + ' plat(s) sans fiche : leurs ventes ne retirent aucune matiere. '
          + 'Ouvrez « Fiches des plats » pour dire ce que chaque portion consomme.',
      }));
    }
  },

  afficherVolet() {
    const matieres = $('#volet-matieres');
    const fiches = $('#volet-fiches');
    if (matieres) matieres.hidden = this.volet !== 'matieres';
    if (fiches) fiches.hidden = this.volet !== 'fiches';
    if (this.volet === 'matieres') this.afficherMatieres();
    else this.afficherPlats();
  },

  correspond(texte) {
    const recherche = this.filtre.trim().toLowerCase();
    if (!recherche) return true;
    return String(texte ?? '').toLowerCase().includes(recherche);
  },

  /* --- Volet « Matieres » ------------------------------------------------ */

  afficherMatieres() {
    const corps = $('#corps-matieres');
    if (!corps) return;
    vider(corps);

    const liste = this.matieres.filter((m) => this.correspond(m.nom));
    if (liste.length === 0) {
      corps.append(creer('tr', {}, [
        creer('td', {
          classe: 'vide', attributs: { colspan: '6' },
          texte: this.matieres.length === 0
            ? 'Aucune matiere. Cliquez « Nouvelle matiere » et ajoutez ce que vous achetez '
              + 'au marche : poisson, pondeuse, escargot, cabri, attieke, huile...'
            : 'Aucune matiere ne correspond a cette recherche.',
        }),
      ]));
      return;
    }
    for (const matiere of liste) corps.append(this.ligneMatiere(matiere));
  },

  ligneMatiere(matiere) {
    const etat = creer('span', {
      classe: 'etiquette-etat etat-' + matiere.etat,
      texte: matiere.etatLibelle,
    });

    const actions = creer('div', { classe: 'actions-ligne' }, [
      creer('button', {
        classe: 'bouton petit', texte: 'Marche',
        attributs: { title: 'Entree de marchandise' },
        sur: { click: () => this.approvisionner(matiere) },
      }),
      creer('button', {
        classe: 'bouton petit discret', texte: 'Compter',
        attributs: { title: 'Remettre le compteur sur ce qui est reellement la' },
        sur: { click: () => this.compter(matiere) },
      }),
      creer('button', {
        classe: 'bouton petit discret', texte: 'Perte',
        sur: { click: () => this.declarerPerte(matiere) },
      }),
      creer('button', {
        classe: 'bouton petit discret', texte: 'Modifier',
        sur: { click: () => this.modifierMatiere(matiere) },
      }),
    ]);

    return creer('tr', {}, [
      creer('td', {}, [
        creer('strong', { texte: matiere.nom }),
        creer('small', { classe: 'sous-ligne', texte: 'en ' + matiere.uniteLibelle.toLowerCase() }),
      ]),
      creer('td', { classe: 'nombre', texte: matiere.prixUnitaire > 0 ? formater(matiere.prixUnitaire) : '-' }),
      creer('td', { classe: 'nombre fort', texte: matiere.stockLibelle }),
      creer('td', { classe: 'nombre', texte: matiere.seuilAlerte > 0 ? matiere.seuilLibelle : '-' }),
      creer('td', {}, [etat]),
      creer('td', {}, [actions]),
    ]);
  },

  /* --- Volet « Fiches des plats » ---------------------------------------- */

  afficherPlats() {
    const corps = $('#corps-fiches');
    if (!corps) return;
    vider(corps);

    const liste = this.plats.filter((p) => this.correspond(p.designation) || this.correspond(p.categorie));
    if (liste.length === 0) {
      corps.append(creer('tr', {}, [
        creer('td', {
          classe: 'vide', attributs: { colspan: '6' },
          texte: this.plats.length === 0
            ? 'Aucun plat a la carte. Les plats sont les articles qui ne partent pas au bar : '
              + 'creez-les dans Articles.'
            : 'Aucun plat ne correspond a cette recherche.',
        }),
      ]));
      return;
    }
    for (const plat of liste) corps.append(this.lignePlat(plat));
  },

  lignePlat(plat) {
    const composition = plat.sansFiche
      ? creer('span', { classe: 'etiquette-etat etat-epuise', texte: 'Pas de fiche' })
      : creer('span', { classe: 'composition-plat' }, [
        creer('span', {
          texte: plat.fiche.filter((l) => !l.choix)
            .map((l) => l.matiere + ' ' + l.quantiteLibelle).join(' + '),
        }),
        // « au choix : Cabri / Poulet / Poisson » : d'un coup d'oeil on voit
        // quels plats poseront une question au serveur.
        plat.fiche.some((l) => l.choix)
          ? creer('small', {
            classe: 'sous-ligne',
            texte: 'au choix : ' + plat.fiche.filter((l) => l.choix)
              .map((l) => l.matiere + ' ' + l.quantiteLibelle).join(' / '),
          })
          : creer('span'),
      ]);

    // « Encore possible » se lit d'un coup d'oeil : c'est le chiffre que le
    // patron veut avant de dire au serveur d'arreter de proposer le cabri.
    const possible = plat.portionsPossibles === null
      ? creer('span', { classe: 'libelle-doux', texte: '-' })
      : creer('strong', {
        classe: plat.portionsPossibles <= 0 ? 'texte-alerte' : '',
        texte: String(plat.portionsPossibles),
      });

    const marge = plat.coutMatiere > 0
      ? formater(plat.marge.gain) + (plat.marge.taux !== null ? '  (' + plat.marge.taux + ' %)' : '')
      : '-';

    return creer('tr', {}, [
      creer('td', {}, [
        creer('strong', { texte: plat.designation }),
        creer('small', { classe: 'sous-ligne', texte: plat.categorie ?? '' }),
      ]),
      creer('td', {}, [composition]),
      creer('td', { classe: 'nombre', texte: plat.coutMatiere > 0 ? formater(plat.coutMatiere) : '-' }),
      creer('td', { classe: 'nombre', texte: formater(plat.prixVente) }),
      creer('td', { classe: 'nombre' + (plat.marge.perte ? ' texte-alerte' : ''), texte: marge }),
      creer('td', { classe: 'nombre' }, [possible]),
      creer('td', {}, [
        creer('button', {
          classe: 'bouton petit', texte: plat.sansFiche ? 'Creer la fiche' : 'Modifier la fiche',
          sur: { click: () => this.modifierFiche(plat) },
        }),
      ]),
    ]);
  },

  /* --- Saisies ----------------------------------------------------------- */

  champUnite(valeur = 'piece') {
    const liste = creer('select');
    for (const u of this.unites) {
      liste.append(creer('option', {
        texte: u.libelle, attributs: { value: u.code, ...(u.code === valeur ? { selected: 'selected' } : {}) },
      }));
    }
    return liste;
  },

  /** Le pas de saisie suit l'unite : entier pour les pieces, virgule au kilo. */
  pasDe(codeUnite) {
    const u = this.unites.find((x) => x.code === codeUnite);
    return u && u.entiere === false ? '0.001' : '1';
  },

  async nouvelleMatiere() {
    const erreur = creer('p', { classe: 'message erreur' });
    const nom = creer('input', { attributs: { type: 'text', placeholder: 'Poisson, pondeuse, escargot, cabri...' } });
    const unite = this.champUnite('piece');
    const prix = creer('input', { attributs: { type: 'number', min: '0', step: '1', placeholder: '1200' } });
    const seuil = creer('input', { attributs: { type: 'number', min: '0', step: '1', placeholder: '5' } });

    const fait = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Nouvelle matiere de cuisine' }),
      creer('p', {
        classe: 'aide',
        texte: 'Ce que vous achetez au marche et qui sert a preparer les plats. '
          + 'Le prix est celui d une unite : un poisson, un kilo de cabri.',
      }),
      erreur,
      creer('label', { texte: 'Nom' }, [nom]),
      creer('label', { texte: 'Compte en' }, [unite]),
      creer('label', { texte: 'Prix d achat d une unite' }, [prix]),
      creer('label', { texte: 'Prevenir quand il reste moins de' }, [seuil]),
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton', texte: 'Creer',
          sur: {
            click: async () => {
              try {
                fermer(await appeler(window.caisse.cuisine.creerMatiere({
                  nom: nom.value,
                  unite: unite.value,
                  prixUnitaire: prix.value === '' ? 0 : Number(prix.value),
                  seuilAlerte: seuil.value === '' ? 0 : Number(seuil.value),
                })));
              } catch (probleme) {
                afficherMessage(erreur, probleme.message);
              }
            },
          },
        }),
      ]),
    ]));

    if (fait) {
      annoncer(fait.nom + ' est suivi en cuisine. Faites « Marche » pour entrer la quantite.', 'succes');
      await this.charger();
    }
  },

  async modifierMatiere(matiere) {
    const erreur = creer('p', { classe: 'message erreur' });
    const nom = creer('input', { attributs: { type: 'text', value: matiere.nom } });
    const unite = this.champUnite(matiere.unite);
    const prix = creer('input', { attributs: { type: 'number', min: '0', step: '1', value: String(matiere.prixUnitaire || '') } });
    const seuil = creer('input', { attributs: { type: 'number', min: '0', step: this.pasDe(matiere.unite), value: String(matiere.seuilAlerte || '') } });

    const fait = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Matiere : ' + matiere.nom }),
      erreur,
      creer('label', { texte: 'Nom' }, [nom]),
      creer('label', { texte: 'Compte en' }, [unite]),
      creer('label', { texte: 'Prix d achat d une unite' }, [prix]),
      creer('label', { texte: 'Prevenir quand il reste moins de' }, [seuil]),
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton discret', texte: 'Retirer de la liste',
          attributs: { title: 'La matiere disparait de l ecran, son historique est conserve' },
          sur: {
            click: async () => {
              if (!(await confirmer('Retirer ' + matiere.nom + ' ?',
                'Elle ne sera plus proposee, mais son historique et les fiches de plat restent.'))) return;
              try {
                fermer(await appeler(window.caisse.cuisine.archiverMatiere({ id: matiere.id, actif: false })));
              } catch (probleme) {
                afficherMessage(erreur, probleme.message);
              }
            },
          },
        }),
        creer('button', {
          classe: 'bouton', texte: 'Enregistrer',
          sur: {
            click: async () => {
              try {
                fermer(await appeler(window.caisse.cuisine.modifierMatiere({
                  id: matiere.id,
                  nom: nom.value,
                  unite: unite.value,
                  prixUnitaire: prix.value === '' ? null : Number(prix.value),
                  seuilAlerte: seuil.value === '' ? null : Number(seuil.value),
                })));
              } catch (probleme) {
                afficherMessage(erreur, probleme.message);
              }
            },
          },
        }),
      ]),
    ]));

    if (fait) {
      annoncer(fait.nom + ' est a jour.', 'succes');
      await this.charger();
    }
  },

  async choisirPuisApprovisionner() {
    if (this.matieres.length === 0) {
      annoncer('Creez d abord une matiere : poisson, pondeuse, cabri...', 'avertissement');
      return this.nouvelleMatiere();
    }
    const choisie = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Marche du jour' }),
      creer('p', { classe: 'aide', texte: 'Quelle matiere est rentree ?' }),
      creer('div', { classe: 'liste-choix' }, this.matieres.map((m) =>
        creer('button', {
          classe: 'choix-ligne', sur: { click: () => fermer(m) },
        }, [
          creer('strong', { texte: m.nom }),
          creer('span', { texte: 'en reserve : ' + m.stockLibelle }),
        ]))),
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Fermer', sur: { click: () => fermer(null) } }),
      ]),
    ]));
    if (choisie) await this.approvisionner(choisie);
  },

  async approvisionner(matiere) {
    const erreur = creer('p', { classe: 'message erreur' });
    const pas = this.pasDe(matiere.unite);
    const quantite = creer('input', { attributs: { type: 'number', min: '0', step: pas, placeholder: '12' } });
    const prix = creer('input', {
      attributs: { type: 'number', min: '0', step: '1', value: String(matiere.prixUnitaire || '') },
    });
    const apercu = creer('p', { classe: 'aide' });

    const rafraichir = () => {
      const q = Number(quantite.value) || 0;
      const p = Number(prix.value) || 0;
      apercu.textContent = q > 0 && p > 0
        ? 'Depense : ' + formater(Math.round(q * p))
        : 'Indiquez la quantite et le prix pour voir ce que coute ce marche.';
    };
    quantite.addEventListener('input', rafraichir);
    prix.addEventListener('input', rafraichir);
    rafraichir();

    const fait = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Marche : ' + matiere.nom }),
      creer('p', {
        classe: 'aide',
        texte: 'En reserve actuellement : ' + matiere.stockLibelle + '. '
          + 'Le prix saisi devient le prix de reference de cette matiere.',
      }),
      erreur,
      creer('label', { texte: 'Quantite rentree (' + matiere.uniteLibelle.toLowerCase() + ')' }, [quantite]),
      creer('label', { texte: 'Prix d une unite' }, [prix]),
      apercu,
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton', texte: 'Enregistrer',
          sur: {
            click: async () => {
              const q = Number(quantite.value);
              if (!(q > 0)) return afficherMessage(erreur, 'Indiquez la quantite rentree.');
              try {
                fermer(await appeler(window.caisse.cuisine.approvisionner({
                  matiereId: matiere.id,
                  quantite: q,
                  prixUnitaire: prix.value === '' ? null : Number(prix.value),
                })));
              } catch (probleme) {
                afficherMessage(erreur, probleme.message);
              }
            },
          },
        }),
      ]),
    ]));

    if (fait) {
      annoncer(fait.matiere.nom + ' : ' + fait.matiere.stockLibelle + ' en reserve.', 'succes');
      await this.charger();
    }
  },

  async compter(matiere) {
    const erreur = creer('p', { classe: 'message erreur' });
    const reel = creer('input', {
      attributs: { type: 'number', min: '0', step: this.pasDe(matiere.unite), value: String(matiere.stock) },
    });
    const motif = creer('input', { attributs: { type: 'text', placeholder: 'comptage du soir' } });

    const fait = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Compter : ' + matiere.nom }),
      creer('p', {
        classe: 'aide',
        texte: 'Le compteur dit ' + matiere.stockLibelle + '. Indiquez ce qu il y a vraiment : '
          + 'le comptage prime toujours sur le calcul.',
      }),
      erreur,
      creer('label', { texte: 'Quantite reellement presente' }, [reel]),
      creer('label', { texte: 'Pourquoi cet ecart' }, [motif]),
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton', texte: 'Corriger',
          sur: {
            click: async () => {
              try {
                fermer(await appeler(window.caisse.cuisine.corriger({
                  matiereId: matiere.id,
                  stockReel: Number(reel.value),
                  motif: motif.value,
                })));
              } catch (probleme) {
                afficherMessage(erreur, probleme.message);
              }
            },
          },
        }),
      ]),
    ]));

    if (fait) {
      annoncer(fait.matiere.nom + ' : ' + fait.matiere.stockLibelle + '.', 'succes');
      await this.charger();
    }
  },

  async declarerPerte(matiere) {
    const erreur = creer('p', { classe: 'message erreur' });
    const quantite = creer('input', { attributs: { type: 'number', min: '0', step: this.pasDe(matiere.unite) } });
    const motif = creer('input', { attributs: { type: 'text', placeholder: 'poisson avarie, sac renverse...' } });

    const fait = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Perte : ' + matiere.nom }),
      creer('p', { classe: 'aide', texte: 'En reserve : ' + matiere.stockLibelle + '.' }),
      erreur,
      creer('label', { texte: 'Quantite perdue' }, [quantite]),
      creer('label', { texte: 'Pourquoi' }, [motif]),
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton', texte: 'Enregistrer la perte',
          sur: {
            click: async () => {
              try {
                fermer(await appeler(window.caisse.cuisine.perte({
                  matiereId: matiere.id,
                  quantite: Number(quantite.value),
                  motif: motif.value,
                })));
              } catch (probleme) {
                afficherMessage(erreur, probleme.message);
              }
            },
          },
        }),
      ]),
    ]));

    if (fait) {
      annoncer(fait.matiere.nom + ' : ' + fait.matiere.stockLibelle + ' apres la perte.', 'succes');
      await this.charger();
    }
  },

  /* --- Fiche d'un plat ---------------------------------------------------- */

  async modifierFiche(plat) {
    if (this.matieres.length === 0) {
      annoncer('Creez d abord les matieres : poisson, pondeuse, cabri...', 'avertissement');
      return this.nouvelleMatiere();
    }

    const erreur = creer('p', { classe: 'message erreur' });
    const lignes = plat.fiche.map((l) => ({
      matiereId: l.matiereId, quantite: l.quantite, choix: Boolean(l.choix),
    }));
    const zone = creer('div', { classe: 'lignes-fiche' });
    const total = creer('p', { classe: 'aide' });

    const matiereDe = (id) => this.matieres.find((m) => m.id === id);

    const redessiner = () => {
      vider(zone);
      if (lignes.length === 0) {
        zone.append(creer('p', {
          classe: 'libelle-doux',
          texte: 'Aucune matiere. Ajoutez ce qu une portion consomme.',
        }));
      }
      lignes.forEach((ligne, index) => {
        const choix = creer('select');
        for (const m of this.matieres) {
          choix.append(creer('option', {
            texte: m.nom + ' (' + m.uniteLibelle.toLowerCase() + ')',
            attributs: { value: String(m.id), ...(m.id === ligne.matiereId ? { selected: 'selected' } : {}) },
          }));
        }
        choix.addEventListener('change', () => {
          ligne.matiereId = Number(choix.value);
          redessiner();
        });

        const matiere = matiereDe(ligne.matiereId);
        const quantite = creer('input', {
          attributs: {
            type: 'number', min: '0', step: this.pasDe(matiere?.unite ?? 'piece'),
            value: String(ligne.quantite || ''),
          },
        });
        quantite.addEventListener('input', () => {
          ligne.quantite = Number(quantite.value) || 0;
          majTotal();
        });

        // « Au choix » : la matiere devient une possibilite parmi d'autres,
        // et la caisse posera la question au moment de la commande.
        const auChoix = creer('input', {
          attributs: { type: 'checkbox', ...(ligne.choix ? { checked: 'checked' } : {}) },
        });
        auChoix.addEventListener('change', () => {
          ligne.choix = auChoix.checked;
          redessiner();
        });

        zone.append(creer('div', { classe: 'ligne-fiche' }, [
          choix,
          quantite,
          creer('label', { classe: 'case-choix', attributs: { title: 'Proposer cette matiere au choix a la commande' } }, [
            auChoix,
            creer('span', { texte: 'au choix' }),
          ]),
          creer('button', {
            classe: 'bouton petit discret', texte: 'Retirer',
            attributs: { type: 'button' },
            sur: {
              click: () => {
                lignes.splice(index, 1);
                redessiner();
              },
            },
          }),
        ]));
      });
      majTotal();
    };

    const majTotal = () => {
      const coutDe = (l) => (l.quantite || 0) * (matiereDe(l.matiereId)?.prixUnitaire ?? 0);
      // Une brochette est au cabri OU au poulet, jamais aux deux : les
      // matieres au choix ne s'additionnent pas, on retient la plus chere.
      let cout = lignes.filter((l) => !l.choix).reduce((t, l) => t + coutDe(l), 0);
      const options = lignes.filter((l) => l.choix);
      if (options.length > 0) cout += Math.max(...options.map(coutDe));
      cout = Math.round(cout);
      const gain = plat.prixVente - cout;
      total.textContent = cout > 0
        ? 'Matiere d une portion : ' + formater(cout)
          + '  -  vendu ' + formater(plat.prixVente)
          + '  -  gain ' + formater(gain)
          + (plat.prixVente > 0 ? '  (' + Math.round((gain / plat.prixVente) * 100) + ' %)' : '')
        : 'Renseignez les quantites pour voir ce que rapporte ce plat.';
    };

    redessiner();

    const fait = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Fiche : ' + plat.designation }),
      creer('p', {
        classe: 'aide',
        texte: 'Ce qu UNE portion consomme. Cochez « au choix » pour les matieres '
          + 'interchangeables : la caisse demandera alors au serveur, a la commande, '
          + 'si la brochette est au cabri, au poulet ou au poisson. Les autres partent '
          + 'a chaque fois.',
      }),
      erreur,
      zone,
      creer('button', {
        classe: 'bouton discret', texte: 'Ajouter une matiere',
        attributs: { type: 'button' },
        sur: {
          click: () => {
            const libre = this.matieres.find((m) => !lignes.some((l) => l.matiereId === m.id));
            if (!libre) return afficherMessage(erreur, 'Toutes les matieres sont deja sur la fiche.');
            lignes.push({ matiereId: libre.id, quantite: 1 });
            redessiner();
          },
        },
      }),
      total,
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton', texte: 'Enregistrer la fiche',
          sur: {
            click: async () => {
              try {
                fermer(await appeler(window.caisse.cuisine.enregistrerFiche({
                  articleId: plat.id,
                  lignes: lignes.map((l) => ({
                    matiereId: l.matiereId, quantite: l.quantite, choix: Boolean(l.choix),
                  })),
                })) ?? []);
              } catch (probleme) {
                afficherMessage(erreur, probleme.message);
              }
            },
          },
        }),
      ]),
    ]));

    if (fait) {
      annoncer(plat.designation + ' : fiche enregistree.', 'succes');
      await this.charger();
    }
  },

  /* --- Historique --------------------------------------------------------- */

  async ouvrirHistorique() {
    let mouvements = [];
    try {
      mouvements = await appeler(window.caisse.cuisine.mouvements({ limite: 100 }));
    } catch (erreur) {
      return annoncer(erreur.message, 'erreur');
    }

    const corps = creer('tbody');
    const remplir = () => {
      vider(corps);
      if (mouvements.length === 0) {
        corps.append(creer('tr', {}, [
          creer('td', { classe: 'vide', attributs: { colspan: '6' }, texte: 'Aucun mouvement de cuisine.' }),
        ]));
        return;
      }
      for (const m of mouvements) corps.append(this.ligneHistorique(m, remplir));
    };
    remplir();

    await ouvrirBoite((fermer) => creer('div', { classe: 'boite-large' }, [
      creer('h3', { texte: 'Historique de la cuisine' }),
      creer('p', {
        classe: 'aide',
        texte: 'Les entrees du marche, les pertes, les comptages et ce que les ventes ont '
          + 'consomme. Une sortie de vente ne s annule pas ici : on annule la vente.',
      }),
      creer('div', { classe: 'tableau-defilant' }, [
        creer('table', { classe: 'tableau' }, [
          creer('thead', {}, [
            creer('tr', {}, [
              creer('th', { texte: 'Quand' }),
              creer('th', { texte: 'Matiere' }),
              creer('th', { classe: 'nombre', texte: 'Mouvement' }),
              creer('th', { classe: 'nombre', texte: 'Reste' }),
              creer('th', { texte: 'Motif' }),
              creer('th', { texte: '' }),
            ]),
          ]),
          corps,
        ]),
      ]),
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton', texte: 'Fermer', sur: { click: () => fermer(true) } }),
      ]),
    ]));
    await this.charger();
  },

  ligneHistorique(m, remplir) {
    const motif = creer('td', {}, [
      creer('span', { texte: m.motif ?? '-' }),
      m.utilisateur ? creer('small', { classe: 'sous-ligne', texte: 'par ' + m.utilisateur }) : creer('span'),
      m.annule
        ? creer('small', { classe: 'sous-ligne texte-alerte', texte: 'Annule : ' + (m.motifAnnulation ?? '') })
        : creer('span'),
    ]);

    let action = creer('span', { classe: 'libelle-doux', texte: m.venteId ? 'vente' : '' });
    if (m.annule) action = creer('span', { classe: 'libelle-doux', texte: 'annule' });
    else if (m.annulable) {
      action = creer('button', {
        classe: 'bouton petit discret', texte: 'Annuler',
        sur: {
          click: async () => {
            const motifSaisi = await this.demanderMotif(m);
            if (!motifSaisi) return;
            try {
              await appeler(window.caisse.cuisine.annuler({ mouvementId: m.id, motif: motifSaisi }));
              annoncer('Mouvement annule.', 'succes');
              m.annule = true;
              m.motifAnnulation = motifSaisi;
              remplir();
            } catch (probleme) {
              annoncer(probleme.message, 'erreur');
            }
          },
        },
      });
    }

    return creer('tr', { classe: m.annule ? 'ligne-annulee' : '' }, [
      creer('td', { texte: heureDe(m.date) }),
      creer('td', { texte: m.matiere }),
      creer('td', { classe: 'nombre fort' + (m.quantite < 0 ? ' texte-alerte' : ''), texte: m.quantiteLibelle }),
      creer('td', { classe: 'nombre', texte: m.stockApresLibelle }),
      motif,
      creer('td', {}, [action]),
    ]);
  },

  async demanderMotif(m) {
    const champ = creer('input', { attributs: { type: 'text', placeholder: 'erreur de saisie' } });
    return ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Annuler : ' + m.matiere + ' ' + m.quantiteLibelle }),
      creer('p', {
        classe: 'aide',
        texte: 'Le mouvement inverse est ecrit : la premiere ligne reste visible, '
          + 'la seconde la corrige.',
      }),
      creer('label', { texte: 'Pourquoi' }, [champ]),
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Retour', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton', texte: 'Annuler le mouvement',
          sur: { click: () => fermer(champ.value.trim() || null) },
        }),
      ]),
    ]));
  },
};
