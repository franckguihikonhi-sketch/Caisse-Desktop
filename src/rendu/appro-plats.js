'use strict';

/*
 * Appro plats. Ecran reserve au mode restaurant.
 *
 * Le matin, le patron dit combien de portions sont pretes et ce que la
 * matiere lui a coute. La journee, le logiciel decompte a chaque vente. Le
 * soir, il declare les invendus. L'ecran repond a une seule question :
 * « qu'est-ce qui rapporte, et qu'est-ce qui est fini ? »
 *
 * Les boissons ne figurent pas ici. Elles ont Achats et Stock.
 */

const ApproPlats = {
  plats: [],
  resume: null,
  filtre: '',

  async activer() {
    const actions = $('#actions-vue');
    vider(actions);
    actions.append(
      creer('button', {
        classe: 'bouton', texte: 'Approvisionner un plat',
        sur: { click: () => this.choisirPuisApprovisionner() },
      }),
      creer('button', {
        classe: 'bouton discret espace-gauche', texte: 'Historique des appros',
        sur: { click: () => this.ouvrirHistorique() },
      }),
      creer('button', {
        classe: 'bouton discret espace-gauche', texte: 'Actualiser',
        sur: { click: () => this.charger() },
      })
    );
    await this.charger();
  },

  async charger() {
    try {
      const donnees = await appeler(window.caisse.approPlats.lister());
      this.plats = donnees.plats;
      this.resume = donnees.resume;
    } catch (erreur) {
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
    this.afficherTable();
  },

  afficherResume() {
    const zone = $('#resume-appro');
    if (!zone) return;
    vider(zone);
    const r = this.resume;
    if (!r) return;

    zone.append(
      this.carte('Plats a la carte', String(r.total), r.suivis + ' avec decompte'),
      this.carte('Epuises', String(r.epuises), 'a ne plus proposer', r.epuises > 0 ? 'alerte' : ''),
      this.carte('Bientot finis', String(r.bientot), 'a preparer', r.bientot > 0 ? 'attention' : ''),
      this.carte('Valeur en cuisine', formater(r.valeurStock), 'matiere en portions pretes')
    );

    // Sans prix d'achat, aucune marge n'est calculable : c'est la premiere
    // chose a corriger, on le dit franchement plutot que d'afficher 0.
    if (r.sansPrixAchat > 0) {
      zone.append(creer('p', {
        classe: 'message erreur visible',
        texte: r.sansPrixAchat + ' plat(s) sans prix d achat : leur marge ne peut pas etre calculee. '
          + 'Cliquez « Prix » sur la ligne pour le renseigner.',
      }));
    }
  },

  platsAffiches() {
    const recherche = this.filtre.trim().toLowerCase();
    if (!recherche) return this.plats;
    return this.plats.filter((p) =>
      (p.designation ?? '').toLowerCase().includes(recherche) ||
      (p.categorie ?? '').toLowerCase().includes(recherche));
  },

  afficherTable() {
    const corps = $('#corps-appro');
    if (!corps) return;
    vider(corps);

    const liste = this.platsAffiches();
    if (liste.length === 0) {
      corps.append(creer('tr', {}, [
        creer('td', {
          classe: 'vide', attributs: { colspan: '7' },
          texte: this.plats.length === 0
            ? 'Aucun plat a la carte. Les plats sont les articles qui ne sont pas servis au bar : '
              + 'creez-les dans Articles avec une famille comme « Plats » ou « Grillades ».'
            : 'Aucun plat ne correspond a cette recherche.',
        }),
      ]));
      return;
    }

    for (const plat of liste) {
      corps.append(this.ligne(plat));
    }
  },

  ligne(plat) {
    const etat = creer('span', {
      classe: 'etiquette-etat etat-' + plat.etat,
      texte: {
        'non-suivi': 'Sans decompte',
        epuise: 'Epuise',
        bientot: 'Bientot fini',
        ok: 'En stock',
      }[plat.etat] ?? plat.etat,
    });

    const marge = plat.marge.prixAchat <= 0
      ? creer('span', { classe: 'libelle-doux', texte: 'prix d achat manquant' })
      : creer('span', {
        classe: plat.marge.perte ? 'montant-negatif' : '',
        texte: formater(plat.marge.gain) + (plat.marge.taux === null ? '' : '  (' + plat.marge.taux + ' %)'),
      });

    return creer('tr', {}, [
      creer('td', {}, [
        creer('strong', { texte: plat.designation }),
        creer('small', { classe: 'libelle-doux', texte: plat.categorie || 'sans famille' }),
      ]),
      creer('td', { classe: 'nombre montant', texte: formater(plat.prixAchat) }),
      creer('td', { classe: 'nombre montant', texte: formater(plat.prixVente) }),
      creer('td', { classe: 'nombre' }, [marge]),
      creer('td', { classe: 'nombre', texte: plat.suiviStock ? String(plat.stock) : '-' }),
      creer('td', {}, [etat]),
      creer('td', { classe: 'actions-ligne' }, [
        creer('button', {
          classe: 'bouton petit', texte: 'Appro',
          sur: { click: () => this.approvisionner(plat) },
        }),
        creer('button', {
          classe: 'bouton discret petit espace-gauche', texte: 'Prix',
          sur: { click: () => this.changerPrix(plat) },
        }),
        plat.suiviStock
          ? creer('button', {
            classe: 'bouton discret petit espace-gauche', texte: 'Invendus',
            sur: { click: () => this.declarerPerte(plat) },
          })
          : creer('span'),
      ]),
    ]);
  },

  async choisirPuisApprovisionner() {
    if (this.plats.length === 0) {
      return annoncer('Creez d abord un plat dans Articles.', 'erreur');
    }
    const plat = await ouvrirBoite((fermer) => {
      const liste = creer('div', { classe: 'liste-choix' });
      for (const p of this.plats) {
        liste.append(creer('button', {
          classe: 'bouton discret choix-ligne',
          texte: p.designation + '  -  ' + formater(p.prixVente),
          sur: { click: () => fermer(p) },
        }));
      }
      return creer('div', {}, [
        creer('h3', { texte: 'Quel plat preparez-vous ?' }),
        liste,
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
        ]),
      ]);
    });
    if (plat) await this.approvisionner(plat);
  },

  async approvisionner(plat) {
    const erreur = creer('p', { classe: 'message erreur' });
    const quantite = creer('input', { attributs: { type: 'number', min: '1', step: '1', placeholder: '20' } });
    const prixAchat = creer('input', {
      attributs: {
        type: 'number', min: '0', step: '1',
        placeholder: plat.prixAchat > 0 ? String(plat.prixAchat) : 'cout matiere d une portion',
        value: plat.prixAchat > 0 ? String(plat.prixAchat) : '',
      },
    });
    const apercu = creer('p', { classe: 'aide' });

    const rafraichir = () => {
      const q = Number(quantite.value) || 0;
      const p = Number(prixAchat.value) || 0;
      const vente = plat.prixVente;
      apercu.textContent = q > 0 && p >= 0
        ? 'Cout de cet appro : ' + formater(q * p)
          + (vente > 0 ? '  -  recette si tout se vend : ' + formater(q * vente)
            + '  -  gain : ' + formater(q * (vente - p)) : '')
        : '';
    };
    quantite.addEventListener('input', rafraichir);
    prixAchat.addEventListener('input', rafraichir);

    const fait = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Appro : ' + plat.designation }),
      creer('p', { classe: 'aide', texte: 'Combien de portions sont pretes, et combien coute la matiere pour UNE portion.' }),
      erreur,
      creer('label', { texte: 'Portions preparees' }, [quantite]),
      creer('label', { texte: 'Prix d achat d une portion' }, [prixAchat]),
      apercu,
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton',
          texte: 'Enregistrer',
          sur: {
            click: async () => {
              const q = Number(quantite.value);
              if (!Number.isInteger(q) || q <= 0) {
                return afficherMessage(erreur, 'Indiquez combien de portions ont ete preparees.');
              }
              try {
                fermer(await appeler(window.caisse.approPlats.approvisionner({
                  articleId: plat.id,
                  quantite: q,
                  prixAchatUnitaire: prixAchat.value === '' ? null : Number(prixAchat.value),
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
      annoncer(fait.designation + ' : ' + fait.stock + ' portion(s) disponibles.', 'succes');
      await this.charger();
    }
  },

  async changerPrix(plat) {
    const erreur = creer('p', { classe: 'message erreur' });
    const achat = creer('input', { attributs: { type: 'number', min: '0', step: '1', value: String(plat.prixAchat || '') } });
    const vente = creer('input', { attributs: { type: 'number', min: '1', step: '1', value: String(plat.prixVente || '') } });
    const apercu = creer('p', { classe: 'aide' });

    const rafraichir = () => {
      const a = Number(achat.value) || 0;
      const v = Number(vente.value) || 0;
      apercu.textContent = v > 0 && a > 0
        ? 'Gain par portion : ' + formater(v - a) + '  (' + Math.round(((v - a) / v) * 100) + ' %)'
        : 'Renseignez les deux prix pour voir la marge.';
    };
    achat.addEventListener('input', rafraichir);
    vente.addEventListener('input', rafraichir);
    rafraichir();

    const fait = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Prix : ' + plat.designation }),
      erreur,
      creer('label', { texte: 'Prix d achat (matiere d une portion)' }, [achat]),
      creer('label', { texte: 'Prix de vente' }, [vente]),
      apercu,
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton', texte: 'Enregistrer',
          sur: {
            click: async () => {
              try {
                fermer(await appeler(window.caisse.approPlats.fixerPrix({
                  articleId: plat.id,
                  prixVente: vente.value === '' ? null : Number(vente.value),
                  prixAchatUnitaire: achat.value === '' ? null : Number(achat.value),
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
      annoncer('Prix enregistres pour ' + fait.designation + '.', 'succes');
      await this.charger();
    }
  },

  /* --- Historique des appros ------------------------------------------------
     Le patron se trompe parfois de plat ou de nombre. Il doit pouvoir defaire
     son geste lui-meme, sans toucher a la base. L'appro annule reste visible,
     barre : on ne cache pas une erreur, on la corrige au vu de tous. */

  async ouvrirHistorique() {
    let appros = [];
    try {
      appros = await appeler(window.caisse.approPlats.historique({ limite: 100 }));
    } catch (erreur) {
      return annoncer(erreur.message, 'erreur');
    }

    const peutAnnuler = App.peut('appro:annuler');
    await ouvrirBoite((fermer) => {
      const liste = creer('div', { classe: 'liste-choix' });

      if (appros.length === 0) {
        liste.append(creer('p', { classe: 'vide', texte: 'Aucun appro enregistre pour le moment.' }));
      }

      for (const appro of appros) {
        const titre = appro.quantite + ' x ' + appro.designation
          + (appro.cout > 0 ? '  -  ' + formater(appro.cout) : '');
        const detail = heureDe(appro.date) + (appro.utilisateur ? '  -  ' + appro.utilisateur : '');

        liste.append(creer('div', { classe: 'ligne-appro' + (appro.annule ? ' annule' : '') }, [
          creer('div', {}, [
            creer('strong', { texte: titre }),
            creer('small', { classe: 'libelle-doux', texte: detail }),
            appro.annule
              ? creer('small', { classe: 'libelle-doux', texte: 'Annule : ' + (appro.motifAnnulation ?? '') })
              : creer('span'),
          ]),
          !appro.annule && peutAnnuler
            ? creer('button', {
              classe: 'bouton discret petit', texte: 'Annuler',
              sur: { click: () => { fermer(null); this.annulerAppro(appro); } },
            })
            : creer('span'),
        ]));
      }

      return creer('div', {}, [
        creer('h3', { texte: 'Historique des appros' }),
        creer('p', {
          classe: 'aide',
          texte: peutAnnuler
            ? 'Annuler un appro remet le stock comme avant. L appro reste affiche, barre, avec la raison.'
            : 'Seul l administrateur peut annuler un appro.',
        }),
        liste,
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton', texte: 'Fermer', sur: { click: () => fermer(null) } }),
        ]),
      ]);
    });
  },

  async annulerAppro(appro) {
    const erreur = creer('p', { classe: 'message erreur' });
    const motif = creer('input', { attributs: { type: 'text', placeholder: 'erreur de saisie, mauvais plat...' } });

    const fait = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Annuler cet appro ?' }),
      creer('p', {
        classe: 'aide',
        texte: appro.quantite + ' x ' + appro.designation + ' du ' + heureDe(appro.date)
          + '. Les ' + appro.quantite + ' portion(s) vont ressortir du stock.',
      }),
      erreur,
      creer('label', { texte: 'Pourquoi' }, [motif]),
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Revenir', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton', texte: 'Annuler l appro',
          sur: {
            click: async () => {
              if (!motif.value.trim()) {
                return afficherMessage(erreur, 'Dites pourquoi cet appro est annule.');
              }
              try {
                fermer(await appeler(window.caisse.approPlats.annuler({
                  mouvementId: appro.id, motif: motif.value.trim(),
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
      annoncer('Appro annule. ' + fait.plat.designation + ' : ' + fait.plat.stock + ' portion(s).', 'succes');
      await this.charger();
    }
  },

  async declarerPerte(plat) {
    const erreur = creer('p', { classe: 'message erreur' });
    const quantite = creer('input', { attributs: { type: 'number', min: '1', step: '1', max: String(plat.stock) } });
    const motif = creer('input', { attributs: { type: 'text', placeholder: 'invendus du soir, plat rate...' } });

    const fait = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Invendus : ' + plat.designation }),
      creer('p', { classe: 'aide', texte: 'Il reste ' + plat.stock + ' portion(s) au compteur. Ce qui est perdu sort du stock et se retrouve dans les pertes.' }),
      erreur,
      creer('label', { texte: 'Portions perdues' }, [quantite]),
      creer('label', { texte: 'Pourquoi' }, [motif]),
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
        creer('button', {
          classe: 'bouton', texte: 'Enregistrer la perte',
          sur: {
            click: async () => {
              const q = Number(quantite.value);
              if (!Number.isInteger(q) || q <= 0) {
                return afficherMessage(erreur, 'Indiquez combien de portions sont perdues.');
              }
              if (!motif.value.trim()) {
                return afficherMessage(erreur, 'Dites pourquoi ces portions sont perdues.');
              }
              try {
                fermer(await appeler(window.caisse.approPlats.perte({
                  articleId: plat.id, quantite: q, motif: motif.value.trim(),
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
      annoncer('Perte enregistree. Il reste ' + fait.stock + ' portion(s).', 'succes');
      await this.charger();
    }
  },
};
