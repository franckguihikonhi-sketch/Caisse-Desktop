'use strict';

/* Ecran « Cloture de periode ».
   On choisit un debut et une fin, on regarde le compte propose, et on arrete.
   Une fois arretee, la periode ne bouge plus : chaque vente est rattachee au
   lot d'achat qui l'a fournie, et ce rattachement est ecrit en base. */

const Clotures = {
  periodes: [],
  detail: null,

  async activer() {
    const actions = $('#actions-vue');
    vider(actions);
    if (App.peut('cloture:gerer')) {
      actions.append(creer('button', {
        classe: 'bouton', texte: 'Cloturer une periode', sur: { click: () => this.nouvelle() },
      }));
    }
    actions.append(creer('button', {
      classe: 'bouton discret espace-gauche', texte: 'Actualiser', sur: { click: () => this.charger() },
    }));
    await this.charger();
  },

  async charger(idVoulu = null) {
    this.periodes = await appeler(window.caisse.clotures.lister({ limite: 50 }));
    const choix = idVoulu ?? this.detail?.id ?? this.periodes[0]?.id ?? null;
    this.detail = choix ? await appeler(window.caisse.clotures.lire({ id: choix })) : null;
    this.afficher();
  },

  jourLocal(date = new Date()) {
    const deux = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + deux(date.getMonth() + 1) + '-' + deux(date.getDate());
  },

  ligne(texte, montant, classe = '') {
    return creer('div', { classe: 'ligne-cloture ' + classe }, [
      creer('span', { texte }),
      creer('span', { classe: 'montant', texte: formater(montant) }),
    ]);
  },

  afficher() {
    const zone = $('#contenu-clotures');
    vider(zone);

    zone.append(creer('div', { classe: 'panneau' }, [
      creer('h3', { texte: 'A quoi sert la cloture' }),
      creer('p', {
        classe: 'aide',
        texte: 'Tant qu une periode n est pas arretee, une facture saisie en retard change le benefice '
          + 'deja annonce. Cloturer rattache chaque vente au lot d achat qui l a fournie, fige les '
          + 'totaux, et verrouille les dates. Un administrateur peut rouvrir, avec motif.',
      }),
    ]));

    const liste = creer('div', { classe: 'panneau' }, [creer('h3', { texte: 'Periodes' })]);
    if (this.periodes.length === 0) {
      liste.append(creer('p', { classe: 'vide compacte', texte: 'Aucune periode cloturee pour le moment.' }));
    }
    for (const p of this.periodes) {
      const choisie = this.detail && this.detail.id === p.id;
      liste.append(creer('div', {
        classe: 'ligne-periode' + (choisie ? ' active' : '') + (p.statut === 'rouverte' ? ' rouverte' : ''),
        sur: { click: () => this.charger(p.id) },
      }, [
        creer('div', {}, [
          creer('strong', { texte: p.numero }),
          creer('span', { classe: 'aide', texte: ' du ' + p.du + ' au ' + p.au }),
        ]),
        creer('span', {
          classe: 'montant',
          texte: p.totaux ? formater(p.totaux.resultat) : '-',
        }),
        creer('span', {
          classe: 'etiquette-statut ' + (p.statut === 'fermee' ? 'fermee' : 'ouverte'),
          texte: p.statut === 'fermee' ? 'Arretee' : 'Rouverte',
        }),
      ]));
    }
    zone.append(liste);

    if (this.detail) zone.append(this.panneauDetail(this.detail));
  },

  panneauDetail(c) {
    const t = c.totaux ?? {};
    const panneau = creer('div', { classe: 'panneau panneau-cloture' }, [
      creer('h3', { texte: 'Periode ' + c.numero + ' — du ' + c.du + ' au ' + c.au }),
      creer('p', {
        classe: 'aide',
        texte: 'Methode : premier entre, premier sorti. Arretee le ' + String(c.clotureLe ?? '').slice(0, 16).replace('T', ' ') + '.',
      }),
      this.ligne('Ventes de la periode', t.ventesPeriode ?? 0),
      this.ligne('Cout d achat des marchandises vendues', -(t.coutMarchandises ?? 0)),
      this.ligne('Depenses de marche', -(t.depenses?.total ?? 0)),
      creer('div', { classe: 'ligne-cloture detail-resultat' }, [
        creer('span', { texte: 'dont matiere' }),
        creer('span', { classe: 'montant', texte: formater(t.depenses?.matiere ?? 0) }),
      ]),
      creer('div', { classe: 'ligne-cloture detail-resultat' }, [
        creer('span', { texte: 'dont fonctionnement' }),
        creer('span', { classe: 'montant', texte: formater(t.depenses?.fonctionnement ?? 0) }),
      ]),
      this.ligne('Resultat', t.resultat ?? 0, (t.resultat ?? 0) < 0 ? 'total alerte' : 'total'),
    ]);

    if ((t.ventesSansAchatConnu ?? 0) > 0) {
      panneau.append(creer('p', {
        classe: 'aide alerte',
        texte: formater(t.ventesSansAchatConnu) + ' de ventes n ont pas trouve de facture d achat : '
          + 'stock d ouverture, ou reception jamais saisie.',
      }));
    }

    if (c.statut === 'fermee' && App.peut('cloture:rouvrir')) {
      panneau.append(creer('div', { classe: 'actions-cloture' }, [
        creer('button', {
          classe: 'bouton discret', texte: 'Rouvrir cette periode',
          sur: { click: () => this.rouvrir(c) },
        }),
      ]));
    }
    if (c.statut === 'rouverte') {
      panneau.append(creer('p', {
        classe: 'aide',
        texte: 'Rouverte le ' + String(c.rouverteLe ?? '').slice(0, 16).replace('T', ' ')
          + ' — motif : ' + (c.motifReouverture ?? ''),
      }));
    }

    const parAchat = creer('div', { classe: 'panneau' }, [
      creer('h3', { texte: 'Ventes rattachees a leur achat' }),
      creer('p', { classe: 'aide', texte: 'Chaque quantite vendue est imputee au lot le plus ancien encore disponible.' }),
    ]);
    const table = creer('table', {}, [
      creer('thead', {}, [creer('tr', {}, [
        creer('th', { texte: 'Facture d achat' }),
        creer('th', { texte: 'Date' }),
        creer('th', { classe: 'nombre', texte: 'Quantite' }),
        creer('th', { classe: 'nombre', texte: 'Cout' }),
        creer('th', { classe: 'nombre', texte: 'Vendu' }),
        creer('th', { classe: 'nombre', texte: 'Benefice' }),
      ])]),
    ]);
    const corps = creer('tbody');
    if ((c.parAchat ?? []).length === 0) {
      corps.append(creer('tr', {}, [
        creer('td', { classe: 'vide', texte: 'Aucune vente de marchandise sur la periode.', attributs: { colspan: '6' } }),
      ]));
    }
    for (const a of c.parAchat ?? []) {
      corps.append(creer('tr', {}, [
        creer('td', { texte: a.achatNumero ?? 'Sans facture connue' }),
        creer('td', { texte: a.dateAchat ? String(a.dateAchat).slice(0, 10) : '-' }),
        creer('td', { classe: 'nombre', texte: String(a.quantiteStock) }),
        creer('td', { classe: 'nombre montant', texte: formater(a.cout) }),
        creer('td', { classe: 'nombre montant', texte: formater(a.chiffreAffaires) }),
        creer('td', { classe: 'nombre montant', texte: formater(a.benefice) }),
      ]));
    }
    table.append(corps);
    parAchat.append(table);

    const groupe = creer('div', { classe: 'clotures-detail' });
    groupe.append(panneau, parAchat);
    return groupe;
  },

  /** Choix de la periode, apercu chiffre, puis validation. */
  async nouvelle() {
    const aujourdhui = this.jourLocal();
    const premier = aujourdhui.slice(0, 8) + '01';

    const faite = await ouvrirBoite((fermer) => {
      const message = creer('div', { classe: 'message' });
      const signaler = (texte) => {
        afficherMessage(message, texte);
        if (typeof message.scrollIntoView === 'function') message.scrollIntoView({ block: 'center' });
      };
      const du = creer('input', { attributs: { type: 'date', value: premier } });
      const au = creer('input', { attributs: { type: 'date', value: aujourdhui } });
      const note = creer('input', { attributs: { type: 'text', maxlength: '240', placeholder: 'note interne (facultatif)' } });
      const resume = creer('div', { classe: 'apercu-cloture' });

      const voir = async () => {
        vider(resume);
        try {
          const vue = await appeler(window.caisse.clotures.apercu({ du: du.value, au: au.value }));
          if (vue.conflit) {
            signaler('Cette periode chevauche la cloture ' + vue.conflit.numero + '.');
            return;
          }
          afficherMessage(message, '');
          resume.append(
            this.ligne('Ventes de la periode', vue.ventesPeriode),
            this.ligne('Cout d achat des marchandises vendues', -vue.coutMarchandises),
            this.ligne('Depenses de marche', -vue.depenses.total),
            this.ligne('Resultat', vue.resultat, vue.resultat < 0 ? 'total alerte' : 'total'),
            creer('p', {
              classe: 'aide',
              texte: vue.nombreAffectations + ' rattachement(s) vente vers achat seront figes.',
            })
          );
          if (vue.ventesSansAchatConnu > 0) {
            resume.append(creer('p', {
              classe: 'aide alerte',
              texte: formater(vue.ventesSansAchatConnu) + ' de ventes sans facture d achat trouvee.',
            }));
          }
          /* Marchandise comptee deux fois : c'est l'erreur qui fausse le plus
             le benefice, et elle ne se voit pas dans les totaux. */
          if (vue.doublonsMatiere.length > 0) {
            resume.append(creer('p', {
              classe: 'aide alerte',
              texte: 'Attention : ' + formater(vue.montantDoublons) + ' semblent comptes deux fois. '
                + 'Une depense de matiere tombe le meme jour et pour le meme montant qu un achat. '
                + 'Sans correction, le benefice affiche est trop bas de ' + formater(vue.montantDoublons) + '.',
            }));
            for (const doublon of vue.doublonsMatiere) {
              resume.append(creer('p', {
                classe: 'aide',
                texte: '— ' + doublon.date + ' : depense ' + doublon.depense
                  + ' et achat ' + doublon.achat + ', ' + formater(doublon.montant)
                  + '. Gardez l achat et supprimez la depense, ou l inverse.',
              }));
            }
          }
          if (vue.matiereDeuxFois) {
            resume.append(creer('p', {
              classe: 'aide alerte',
              texte: 'Attention : la matiere de la cuisine est comptee deux fois. '
                + formater(vue.matiereDeuxFois.coutPlats) + ' viennent du prix d achat des plats vendus, '
                + 'et ' + formater(vue.matiereDeuxFois.depensesMatiere) + ' des depenses de marche. '
                + 'Gardez une seule des deux methodes : le benefice affiche est trop bas de '
                + formater(Math.min(vue.matiereDeuxFois.coutPlats, vue.matiereDeuxFois.depensesMatiere)) + '.',
            }));
          }
        } catch (erreur) {
          signaler(erreur.message);
        }
      };
      du.addEventListener('change', voir);
      au.addEventListener('change', voir);
      voir();

      const valider = async () => {
        try {
          const faite2 = await appeler(window.caisse.clotures.cloturer({
            du: du.value, au: au.value, note: note.value,
          }));
          fermer(faite2);
        } catch (erreur) {
          signaler(erreur.message);
        }
      };

      return creer('div', { classe: 'formulaire-cloture' }, [
        creer('h3', { texte: 'Cloturer une periode' }),
        creer('div', { classe: 'corps-cloture' }, [
          creer('p', {
            classe: 'aide',
            texte: 'Apres validation, plus aucune vente, aucun achat et aucune depense ne pourra etre '
              + 'saisi a ces dates. Les corrections se font par une operation datee du jour.',
          }),
          creer('label', { texte: 'Du' }, [du]),
          creer('label', { texte: 'Au' }, [au]),
          creer('label', { texte: 'Note' }, [note]),
          creer('h4', { texte: 'Ce qui sera fige' }),
          resume,
          message,
        ]),
        creer('div', { classe: 'actions' }, [
          creer('button', {
            classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' },
            sur: { click: () => fermer(null) },
          }),
          creer('button', {
            classe: 'bouton', texte: 'Cloturer', attributs: { type: 'button' },
            sur: { click: valider },
          }),
        ]),
      ]);
    });

    if (faite) await this.charger(faite.id);
  },

  async rouvrir(periode) {
    const motif = await ouvrirBoite((fermer) => {
      const message = creer('div', { classe: 'message' });
      const champ = creer('input', { attributs: { type: 'text', maxlength: '240', placeholder: 'facture du 12 retrouvee' } });
      const valider = () => {
        if (!champ.value.trim()) {
          afficherMessage(message, 'Le motif est obligatoire : il restera dans l historique.');
          return;
        }
        fermer(champ.value.trim());
      };
      return creer('div', {}, [
        creer('h3', { texte: 'Rouvrir la periode ' + periode.numero }),
        creer('p', {
          classe: 'aide',
          texte: 'Les rattachements figes seront effaces et les dates redeviendront modifiables. '
            + 'Le motif part dans le journal d audit.',
        }),
        creer('label', { texte: 'Motif' }, [champ]),
        message,
        creer('div', { classe: 'actions' }, [
          creer('button', {
            classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' },
            sur: { click: () => fermer(null) },
          }),
          creer('button', {
            classe: 'bouton', texte: 'Rouvrir', attributs: { type: 'button' }, sur: { click: valider },
          }),
        ]),
      ]);
    });
    if (!motif) return;
    try {
      await appeler(window.caisse.clotures.rouvrir({ id: periode.id, motif }));
      await this.charger(periode.id);
    } catch (erreur) {
      await confirmer('Reouverture refusee', erreur.message, 'Fermer');
    }
  },
};
