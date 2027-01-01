'use strict';

/* Journal du jour et cloture de caisse. La cloture est la somme des ventes non
   annulees, ventilee par mode de paiement et par taux de TVA : c'est le chiffre
   que le commercant compare a ce qu'il a dans le tiroir. */

function ligneSession(etiquette, valeur, classe = '') {
  return creer('div', { classe: 'ligne-cloture ' + classe }, [
    creer('span', { texte: etiquette }),
    creer('span', { classe: 'montant', texte: valeur }),
  ]);
}

const Journal = {
  jour: null,
  // Faux : on ne montre que le service en cours, celui de la caissiere qui
  // tient la caisse maintenant. Vrai : toute la journee, toutes caissieres
  // confondues, pour la patronne.
  toutLeJour: false,
  // Moyen de paiement mis en avant : '' = tous. La patronne touche « Wave »
  // et ne voit plus que les tickets Wave, de quoi rapprocher son compte.
  moyenFiltre: '',
  dernieresVentes: [],

  async activer() {
    if (!this.jour) this.jour = new Date().toISOString().slice(0, 10);

    const actions = $('#actions-vue');
    vider(actions);
    const champ = creer('input', {
      attributs: { type: 'date', value: this.jour },
      sur: { change: (e) => { this.jour = e.target.value; this.charger(); } },
    });
    const bascule = creer('button', {
      classe: 'bouton discret espace-gauche' + (this.toutLeJour ? ' actif' : ''),
      texte: this.toutLeJour ? 'Voir mon service' : 'Voir toute la journee',
      attributs: { type: 'button', title: 'Chaque caissiere ne voit que son service ; la journee entiere reste consultable.' },
      sur: { click: () => { this.toutLeJour = !this.toutLeJour; this.activer(); } },
    });
    actions.append(
      creer('label', { classe: 'etiquette-en-ligne', texte: 'Journee' }, [champ]),
      bascule,
      creer('button', { classe: 'bouton discret espace-gauche', texte: 'Ouvrir / fermer', sur: { click: () => this.actionCaisse() } })
    );

    await this.charger();
  },

  async charger() {
    const [ventes, cloture, etatCaisse, parServeur] = await Promise.all([
      appeler(window.caisse.ventes.journal({ jour: this.jour, toutLeJour: this.toutLeJour })),
      appeler(window.caisse.ventes.cloture({ jour: this.jour, toutLeJour: this.toutLeJour })),
      appeler(window.caisse.caisseJournee.etat()),
      appeler(window.caisse.ventes.parServeur({ jour: this.jour, toutLeJour: this.toutLeJour })).catch(() => []),
    ]);
    this.afficherSession(etatCaisse);
    this.dernieresVentes = ventes;
    this.afficherDetailPaiements(ventes);
    this.afficherVentes(ventes);
    this.afficherCloture(cloture, parServeur ?? []);
  },

  afficherSession(etat) {
    const panneau = $('#panneau-session-caisse');
    vider(panneau);
    panneau.append(creer('h3', { texte: 'Ouverture / fermeture' }));

    if (!etat.ouverte) {
      panneau.append(
        creer('p', { texte: 'La caisse est fermee. Aucune vente ne peut etre encaissee tant qu elle n est pas ouverte.' }),
        creer('button', { classe: 'bouton pleine-largeur', texte: 'Ouvrir la caisse', sur: { click: () => this.ouvrirCaisse() } })
      );
      return;
    }

    const r = etat.resume;
    panneau.append(
      creer('div', { classe: 'badge-session ouvert', texte: 'Ouverte depuis ' + heureDe(etat.session.ouverteLe) + ' par ' + etat.session.ouvertPar }),
      ligneSession('Fond ouverture', formater(etat.session.fondOuverture)),
      ligneSession('Especes theoriques en tiroir', formater(r.totalTheorique), 'forte'),
      ligneSession('Ventes encaissees', formater(r.ventesEncaissees)),
      ligneSession('Ventes a credit', formater(r.ventesCredit)),
      ligneSession('Reglements clients', formater(r.entreesCreances)),
      ligneSession('Paiements fournisseurs', '-' + formater(r.sortiesFournisseurs)),
      r.sortiesRetoursClients > 0 ? ligneSession('Retours clients rembourses', '-' + formater(r.sortiesRetoursClients)) : creer('span'),
      creer('button', { classe: 'bouton danger pleine-largeur espace-haut', texte: 'Fermer la caisse', sur: { click: () => this.fermerCaisse(r) } })
    );
  },

  async actionCaisse() {
    const etat = await appeler(window.caisse.caisseJournee.etat());
    if (etat.ouverte) await this.fermerCaisse(etat.resume);
    else await this.ouvrirCaisse();
  },

  async ouvrirCaisse() {
    const ouverte = await ouvrirBoite((fermer) => {
      const fond = creer('input', { attributs: { type: 'number', min: '0', step: '5', value: '0', required: 'required' } });
      const note = creer('input', { attributs: { type: 'text', placeholder: 'observation optionnelle' } });
      const erreur = creer('p', { classe: 'message erreur' });
      return creer('form', { sur: { submit: async (e) => {
        e.preventDefault();
        try {
          fermer(await appeler(window.caisse.caisseJournee.ouvrir({
            fondOuverture: Number(fond.value) || 0,
            note: note.value,
          })));
        } catch (probleme) { afficherMessage(erreur, probleme.message); }
      } } }, [
        creer('h3', { texte: 'Ouvrir la caisse' }),
        erreur,
        creer('label', { texte: 'Fond de caisse au depart' }, [fond]),
        creer('label', { texte: 'Note' }, [note]),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton', texte: 'Ouvrir', attributs: { type: 'submit' } }),
        ]),
      ]);
    });
    if (ouverte) await this.charger();
    return ouverte;
  },

  async fermerCaisse(resume = null) {
    if (!resume) resume = (await appeler(window.caisse.caisseJournee.etat())).resume;
    const fermee = await ouvrirBoite((fermer) => {
      const fond = creer('input', { attributs: { type: 'number', min: '0', step: '5', value: String(resume.totalTheorique), required: 'required' } });
      const note = creer('input', { attributs: { type: 'text', placeholder: 'ecart explique, observation...' } });
      const ecart = creer('p', { classe: 'message visible succes', texte: 'Ecart prevu : 0 F' });
      const erreur = creer('p', { classe: 'message erreur' });
      const recalculer = () => {
        const difference = (Number(fond.value) || 0) - resume.totalTheorique;
        afficherMessage(ecart, 'Ecart prevu : ' + formater(difference), difference === 0 ? 'succes' : 'erreur');
      };
      fond.addEventListener('input', recalculer);
      return creer('form', { sur: { submit: async (e) => {
        e.preventDefault();
        try {
          fermer(await appeler(window.caisse.caisseJournee.fermer({
            fondFermeture: Number(fond.value) || 0,
            note: note.value,
          })));
        } catch (probleme) { afficherMessage(erreur, probleme.message); }
      } } }, [
        creer('h3', { texte: 'Fermer la caisse' }),
        creer('p', { texte: 'Especes theoriques : ' + formater(resume.totalTheorique) }),
        erreur,
        creer('label', { texte: 'Especes comptees' }, [fond]),
        ecart,
        creer('label', { texte: 'Note de fermeture' }, [note]),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton danger', texte: 'Fermer', attributs: { type: 'submit' } }),
        ]),
      ]);
    });
    if (fermee) await this.charger();
    return fermee;
  },

  /**
   * Le detail de chaque moyen de paiement.
   *
   * « Combien est tombe sur Wave ce soir ? » doit se lire d'un coup d'oeil,
   * sans compter les tickets a la main : un compteur par moyen, avec le
   * nombre de tickets et le montant. Toucher un compteur n'affiche plus que
   * ses tickets, c'est ce qu'on rapproche du telephone ou du tiroir.
   */
  afficherDetailPaiements(ventes) {
    const zone = $('#detail-paiements');
    if (!zone) return;
    vider(zone);

    const vivantes = ventes.filter((v) => !v.annulee);
    const parMoyen = new Map();
    for (const v of vivantes) {
      const code = String(v.modePaiement ?? '').toLowerCase() || 'especes';
      const compteur = parMoyen.get(code) ?? { mode: code, nombre: 0, total: 0 };
      compteur.nombre += 1;
      compteur.total += v.montantNet ?? v.totalTtc;
      parMoyen.set(code, compteur);
    }

    if (parMoyen.size === 0) {
      this.moyenFiltre = '';
      return;
    }

    // Un moyen qui n'a plus aucun ticket ne doit pas garder le filtre actif,
    // sinon la liste resterait vide sans qu'on comprenne pourquoi.
    if (this.moyenFiltre && !parMoyen.has(this.moyenFiltre)) this.moyenFiltre = '';

    const total = vivantes.reduce((s, v) => s + (v.montantNet ?? v.totalTtc), 0);
    const carte = (code, titre, nombre, montant) => creer('button', {
      classe: 'carte-paiement' + (this.moyenFiltre === code ? ' actif' : ''),
      attributs: { type: 'button' },
      sur: {
        click: () => {
          this.moyenFiltre = this.moyenFiltre === code ? '' : code;
          this.afficherDetailPaiements(this.dernieresVentes);
          this.afficherVentes(this.dernieresVentes);
        },
      },
    }, [
      creer('span', { classe: 'moyen', texte: titre }),
      creer('strong', { classe: 'montant', texte: formater(montant) }),
      creer('span', { classe: 'compte', texte: nombre + ' ticket' + (nombre > 1 ? 's' : '') }),
    ]);

    zone.append(carte('', 'Tous les moyens', vivantes.length, total));
    const classes = globalThis.Paiements?.classer
      ? globalThis.Paiements.classer([...parMoyen.values()])
      : [...parMoyen.values()].map((c) => ({ ...c, libelle: c.mode }));
    for (const c of classes) {
      zone.append(carte(c.mode, c.libelle, c.nombre, c.total));
    }
  },

  afficherVentes(ventes) {
    const corps = $('#corps-journal');
    vider(corps);

    const filtrees = this.moyenFiltre
      ? ventes.filter((v) => String(v.modePaiement ?? '').toLowerCase() === this.moyenFiltre)
      : ventes;

    if (filtrees.length === 0) {
      corps.append(creer('tr', {}, [
        creer('td', {
          classe: 'vide',
          texte: this.moyenFiltre
            ? 'Aucun ticket paye par ' + (globalThis.Paiements?.libelle(this.moyenFiltre) ?? this.moyenFiltre) + ' ce jour-la.'
            : 'Aucune vente ce jour-la.',
          attributs: { colspan: '7' },
        }),
      ]));
      return;
    }

    for (const vente of filtrees) {
      const actions = creer('td', { classe: 'nombre' }, [
        creer('button', {
          classe: 'bouton discret', texte: 'Ticket',
          sur: { click: () => this.voirTicket(vente.id) },
        }),
      ]);
      if (!vente.annulee) {
        if (App.peut('vente:retour')) {
          actions.append(creer('button', {
            classe: 'bouton discret espace-gauche', texte: 'Retour',
            sur: { click: () => this.retourner(vente) },
          }));
        }
        if (App.peut('vente:annuler')) {
          actions.append(creer('button', {
            classe: 'bouton discret espace-gauche', texte: 'Annuler',
            sur: { click: () => this.annuler(vente) },
          }));
        }
      }

      corps.append(creer('tr', { classe: vente.annulee ? 'annulee' : '' }, [
        creer('td', { texte: vente.numero }),
        creer('td', { texte: heureDe(vente.date) }),
        creer('td', { texte: vente.caissier }),
        creer('td', { texte: (LIBELLES_PAIEMENT[vente.modePaiement] ?? vente.modePaiement) + (vente.clientNom ? ' - ' + vente.clientNom : '') }),
        creer('td', { classe: 'nombre montant', texte: formater(vente.totalTtc) }),
        creer('td', { classe: 'nombre montant retour-client-montant', texte: vente.totalRetours > 0 ? formater(vente.totalRetours) : '-' }),
        actions,
      ]));
    }
  },

  afficherCloture(z, parServeur = []) {
    const panneau = $('#panneau-cloture');
    vider(panneau);

    const ligne = (etiquette, valeur, classe = '') =>
      creer('div', { classe: 'ligne-cloture ' + classe }, [
        creer('span', { texte: etiquette }),
        creer('span', { classe: 'montant', texte: valeur }),
      ]);

    // Trois situations : un service ouvert, une caisse fermee (le compteur
    // est alors a zero, c'est le but de la cloture), ou la journee entiere
    // demandee expressement.
    const caisseFermee = z.serviceEnCours && Number(z.sessionId) <= 0;
    panneau.append(creer('h3', {
      texte: caisseFermee
        ? 'Caisse fermee - compteur a zero'
        : z.serviceEnCours ? 'Cloture du service en cours' : 'Cloture du ' + z.jour,
    }));
    if (z.serviceEnCours) {
      panneau.append(creer('p', {
        classe: 'aide',
        texte: caisseFermee
          ? 'Le service est termine : le compteur repart de zero pour la caissiere suivante. '
            + 'Le total de la journee reste consultable par « Voir toute la journee ».'
          : 'Depuis l ouverture de la caisse. Chaque fermeture remet ce compteur a zero : '
            + 'la caissiere suivante part d une caisse neuve.',
      }));
    }
    panneau.append(ligne('Ventes', String(z.nombreVentes)));
    panneau.append(ligne('Chiffre d affaires', formater(z.totalTtc), 'forte'));
    if (z.totalRetoursClients > 0) {
      panneau.append(ligne('Retours clients', '-' + formater(z.totalRetoursClients)));
      panneau.append(ligne('Chiffre net', formater(z.chiffreAffairesNet), 'forte'));
    }
    panneau.append(ligne('Total encaisse', formater(z.totalEncaisse ?? z.totalTtc)));
    if (z.totalRetoursRembourses > 0) panneau.append(ligne('Remboursements clients', '-' + formater(z.totalRetoursRembourses)));
    if (z.totalCredit > 0) panneau.append(ligne('Ventes a credit', formater(z.totalCredit)));
    if (z.totalRetoursDeduitsCreances > 0) panneau.append(ligne('Retours deduits credits', '-' + formater(z.totalRetoursDeduitsCreances)));
    if (z.totalAvoirsClients > 0) panneau.append(ligne('Avoirs clients', formater(z.totalAvoirsClients)));
    // Rappel pour la patronne : ce que la maison a fait depuis ce matin,
    // toutes caissieres confondues.
    if (z.serviceEnCours && z.jourEntier && z.jourEntier.totalTtc !== z.totalTtc) {
      panneau.append(ligne('Journee entiere (' + z.jourEntier.nombreVentes + ' ventes)',
        formater(z.jourEntier.totalTtc)));
    }

    // Qui a encaisse quoi : controle de caisse en boutique, base de la
    // commission dans un maquis.
    if (parServeur.length > 0) {
      panneau.append(creer('h3', { classe: 'espace-haut', texte: 'Par caissier / serveur' }));
      for (const personne of parServeur) {
        panneau.append(ligne(
          personne.nom + '  (' + personne.nombre + ')',
          formater(personne.total) + (personne.credit > 0 ? '  dont ' + formater(personne.credit) + ' a credit' : '')
        ));
      }
    }

    if (z.remise > 0) panneau.append(ligne('Remises accordees', '-' + formater(z.remise)));
    if (z.ventesAnnulees > 0) panneau.append(ligne('Ventes annulees', String(z.ventesAnnulees)));

    if (z.parPaiement.length > 0) {
      panneau.append(creer('h3', { classe: 'espace-haut', texte: 'Par moyen de paiement' }));
      const ranges = globalThis.Paiements?.classer
        ? globalThis.Paiements.classer(z.parPaiement)
        : z.parPaiement.map((p) => ({ ...p, libelle: LIBELLES_PAIEMENT[p.mode] }));
      for (const p of ranges) {
        panneau.append(ligne(p.libelle + ' (' + p.nombre + ')', formater(p.ttc)));
        // Pour les especes, le tiroir se verifie aussi a la monnaie rendue.
        if (p.mode === 'especes' && p.rendu > 0) {
          panneau.append(ligne('   dont monnaie rendue', '-' + formater(p.rendu), 'detail-cloture'));
        }
      }
    }

    if (z.parTaux.length > 0) {
      panneau.append(creer('h3', { classe: 'espace-haut', texte: 'TVA collectee' }));
      for (const t of z.parTaux) {
        panneau.append(ligne('Base HT ' + t.taux + ' %', formater(t.base)));
        panneau.append(ligne('TVA ' + t.taux + ' %', formater(t.tva)));
      }
      panneau.append(ligne('Total TVA', formater(z.totalTva), 'forte'));
    }
  },

  async retourner(venteCourte) {
    const vente = await appeler(window.caisse.ventes.lire({ id: venteCourte.id }));
    const lignesDisponibles = vente.panier.lignes.filter((l) => l.quantiteRetourable > 0);
    if (lignesDisponibles.length === 0) {
      return ouvrirBoite((fermer) => creer('div', {}, [
        creer('h3', { texte: 'Aucun retour possible' }),
        creer('p', { texte: 'Toutes les marchandises de cette vente ont deja ete retournees.' }),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton', texte: 'Fermer', sur: { click: () => fermer(null) } }),
        ]),
      ]));
    }

    const retour = await ouvrirBoite((fermer) => {
      const erreur = creer('p', { classe: 'message erreur' });
      const date = creer('input', { attributs: { type: 'date', value: new Date().toISOString().slice(0, 10), required: 'required' } });
      const reference = creer('input', { attributs: { type: 'text', placeholder: 'numero avoir / bon retour' } });
      const mode = creer('select', {}, [
        creer('option', { texte: 'Avoir client / pas de sortie caisse', attributs: { value: 'avoir' } }),
        creer('option', { texte: 'Remboursement especes', attributs: { value: 'especes' } }),
        creer('option', { texte: 'Remboursement mobile money', attributs: { value: 'mobile' } }),
        creer('option', { texte: 'Remboursement carte', attributs: { value: 'carte' } }),
      ]);
      const note = creer('input', { attributs: { type: 'text', placeholder: 'motif, observation...' } });
      const lignesZone = creer('div', { classe: 'lignes-retour-client' });
      const totalZone = creer('div', { classe: 'total-retour-client' });
      const champs = new Map();

      const recalculer = () => {
        let total = 0;
        let pieces = 0;
        for (const l of lignesDisponibles) {
          const q = Number(champs.get(l.id).value) || 0;
          if (q === l.quantiteRetourable) total += l.totalRetourable;
          else total += Math.min(l.totalRetourable, Math.round((l.totalTtc * q) / l.quantite));
          pieces += q * l.facteurStock;
        }
        totalZone.textContent = 'Retour client : ' + formater(total) + ' — Entree stock : ' + pieces + ' ' + motPieces();
      };

      for (const l of lignesDisponibles) {
        const quantite = creer('input', {
          attributs: {
            type: 'number', min: '0', max: String(l.quantiteRetourable), step: '1', value: '0',
          },
          sur: { input: recalculer },
        });
        champs.set(l.id, quantite);
        lignesZone.append(creer('div', { classe: 'ligne-retour-client' }, [
          creer('div', {}, [
            creer('strong', { texte: l.designation }),
            creer('span', { texte: 'Vendu : ' + l.quantite + ' ' + libelleUnite(l.uniteVente, l.quantite) + ' — deja retourne : ' + l.quantiteRetournee }),
            creer('span', { texte: 'Retour possible : ' + l.quantiteRetourable + ' ' + libelleUnite(l.uniteVente, l.quantiteRetourable) + ' (' + formaterStock(l.quantiteStockRetourable, l) + ')' }),
          ]),
          creer('span', { classe: 'montant', texte: 'Reste ' + formater(l.totalRetourable) }),
          creer('label', { texte: 'Quantite retour' }, [quantite]),
        ]));
      }

      const enregistrer = async () => {
        const lignes = lignesDisponibles.map((l) => ({
          ligneVenteId: l.id,
          quantite: Number(champs.get(l.id).value) || 0,
        })).filter((l) => l.quantite > 0);
        if (lignes.length === 0) return afficherMessage(erreur, 'Indiquez au moins une quantite a retourner.');
        try {
          fermer(await appeler(window.caisse.ventes.retourner({
            venteId: vente.id,
            dateRetour: date.value,
            referenceDocument: reference.value,
            modeRemboursement: mode.value,
            note: note.value,
            lignes,
          })));
        } catch (probleme) {
          afficherMessage(erreur, probleme.message);
        }
      };

      recalculer();
      const aide = vente.paiement.mode === 'credit'
        ? 'La dette client sera diminuee automatiquement. Si la dette est deja reglee, le reste sera traite selon le mode choisi.'
        : 'Le stock sera augmente. Choisissez avoir client ou remboursement ; le remboursement especes sortira de la caisse ouverte.';
      return creer('form', {
        classe: 'formulaire-retour-client',
        sur: { submit: (e) => { e.preventDefault(); enregistrer(); } },
      }, [
        creer('h3', { texte: 'Retour client - ' + vente.numero }),
        creer('p', { classe: 'aide', texte: aide }),
        erreur,
        creer('div', { classe: 'grille-formulaire' }, [
          creer('label', { texte: 'Date retour' }, [date]),
          creer('label', { texte: 'Document / avoir' }, [reference]),
          creer('label', { texte: 'Mode' }, [mode]),
          creer('label', { texte: 'Note' }, [note]),
        ]),
        lignesZone,
        totalZone,
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton', texte: 'Valider le retour', attributs: { type: 'submit' } }),
        ]),
      ]);
    });

    if (retour) {
      await this.charger();
      await ouvrirBoite((fermer) => creer('div', {}, [
        creer('h3', { texte: 'Retour enregistre' }),
        creer('p', { texte: retour.numero + ' — montant ' + formater(retour.totalTtc) }),
        creer('p', { classe: 'aide', texte: retour.montantDeduitCreance > 0 ? 'Deduit de la dette client : ' + formater(retour.montantDeduitCreance) : (retour.montantRembourse > 0 ? 'Rembourse : ' + formater(retour.montantRembourse) : 'Avoir client : ' + formater(retour.montantAvoir)) }),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton', texte: 'Fermer', sur: { click: () => fermer(null) } }),
        ]),
      ]));
    }
    return retour;
  },

  async voirTicket(id) {
    const vente = await appeler(window.caisse.ventes.lire({ id }));
    await ouvrirBoite((fermer) =>
      creer('div', {}, [
        creer('h3', { texte: 'Ticket ' + vente.numero + (vente.annulee ? ' (annulee)' : '') }),
        creer('pre', { classe: 'ticket', texte: apercuTicket(vente) }),
        creer('div', { classe: 'actions' }, [
          creer('button', {
            classe: 'bouton discret', texte: 'Imprimer',
            sur: {
              click: async (e) => {
                e.target.disabled = true;
                try { await appeler(window.caisse.ticket.imprimer({ id })); }
                catch (erreur) { e.target.textContent = erreur.message; }
                finally { e.target.disabled = false; }
              },
            },
          }),
          creer('button', {
            classe: 'bouton discret', texte: 'Ticket PDF',
            sur: {
              click: async (e) => {
                e.target.disabled = true;
                try { await appeler(window.caisse.ticket.pdf({ id })); }
                catch (erreur) { e.target.textContent = erreur.message; }
                finally { e.target.disabled = false; }
              },
            },
          }),
          creer('button', {
            classe: 'bouton discret', texte: 'Facture A4',
            sur: {
              click: async (e) => {
                e.target.disabled = true;
                try { await appeler(window.caisse.ticket.factureImprimer({ id })); }
                catch (erreur) { e.target.textContent = erreur.message; }
                finally { e.target.disabled = false; }
              },
            },
          }),
          creer('button', {
            classe: 'bouton discret', texte: 'Facture PDF',
            sur: {
              click: async (e) => {
                e.target.disabled = true;
                try { await appeler(window.caisse.ticket.facturePdf({ id })); }
                catch (erreur) { e.target.textContent = erreur.message; }
                finally { e.target.disabled = false; }
              },
            },
          }),
          creer('button', { classe: 'bouton', texte: 'Fermer', sur: { click: () => fermer(null) } }),
        ]),
      ])
    );
  },

  async annuler(vente) {
    const motif = await ouvrirBoite((fermer) => {
      const champ = creer('input', { attributs: { type: 'text', placeholder: 'erreur de saisie, retour client...', required: 'required' } });
      const erreur = creer('p', { classe: 'message erreur' });
      return creer('form', { sur: { submit: (e) => {
        e.preventDefault();
        if (!champ.value.trim()) return afficherMessage(erreur, 'Le motif est obligatoire pour l historique.');
        fermer(champ.value.trim());
      } } }, [
        creer('h3', { texte: 'Annuler la vente ' + vente.numero + ' ?' }),
        creer('p', { texte: 'Les articles retournent en stock. La vente reste au journal, barree.' }),
        erreur,
        creer('label', { texte: 'Motif obligatoire' }, [champ]),
        creer('div', { classe: 'actions' }, [
          creer('button', {
            classe: 'bouton discret', texte: 'Renoncer',
            attributs: { type: 'button' }, sur: { click: () => fermer(null) },
          }),
          creer('button', { classe: 'bouton danger', texte: 'Annuler la vente', attributs: { type: 'submit' } }),
        ]),
      ]);
    });

    if (motif === null) return;
    await appeler(window.caisse.ventes.annuler({ id: vente.id, motif }));
    await this.charger();
  },
};
