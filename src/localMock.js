// Base locale de développement, dans le navigateur (localStorage).
// Utilisée seulement quand on lance le site avec `npm run dev` sans
// Netlify Functions. Les données restent dans ce navigateur.
// Base vide au départ. Aucune donnée réelle, jamais.
//
// Le mot de passe du mode local est la valeur par défaut de développement
// ("change-moi"). Sur le vrai site, le mot de passe vient de la variable
// d'environnement BUREAU_PASSWORD (voir README).

import { desistementOuvert, lieuDepartParDefaut, formaterNumeroCarte } from './data.js'

// Prochain numéro de carte de membre : AERD-2026-001, AERD-2026-002, ...
function prochainNumeroCarteLocal(etat) {
  const annee = new Date().getFullYear()
  let n = 0
  for (const m of etat.membres) {
    const match = new RegExp('^AERD-' + annee + '-(\\d+)$').exec(m.numero_carte || '')
    if (match) n = Math.max(n, parseInt(match[1], 10))
  }
  return formaterNumeroCarte(annee, n + 1)
}

const CLE = 'aerd-local-v1'
const MOT_DE_PASSE_DEV = 'change-moi'
const MOT_DE_PASSE_DEV_CARAVANES = 'change-moi-caravanes'
const MOT_DE_PASSE_DEV_CARTES = 'change-moi-cartes'
const MOT_DE_PASSE_DEV_BUDGET = 'change-moi-budget'

function etatVide() {
  return {
    membres: [],
    chauffeurs: [],
    caravanes: [],
    inscriptions: [],
    bureau: [],
    cotisations: [],
    dons_tickets: [],
    inscriptions_tickets: [],
    parametres: {},
    depenses: [],
    seq: { membre: 1, chauffeur: 1, caravane: 1, inscription: 1, bureau: 1, cotisation: 1, don: 1, inscription_ticket: 1, depense: 1 }
  }
}

function charger() {
  try {
    const brut = localStorage.getItem(CLE)
    if (brut) return JSON.parse(brut)
  } catch {
    // données illisibles : on repart d'une base vide
  }
  return etatVide()
}

function sauver(etat) {
  localStorage.setItem(CLE, JSON.stringify(etat))
}

function nettoyerTexte(v) {
  return String(v || '').trim()
}

function erreur(message) {
  const e = new Error(message)
  e.status = 400
  throw e
}

function exigerAuth(opts) {
  if (!opts.token || opts.token !== jetonLocal()) {
    const e = new Error('Accès refusé. Connecte-toi à l’espace bureau.')
    e.status = 401
    throw e
  }
}

// Jeton du mode local : simple signature du mot de passe (développement seulement).
function hachageSimple(texte) {
  let h = 0
  for (let i = 0; i < texte.length; i++) {
    h = (h * 31 + texte.charCodeAt(i)) >>> 0
  }
  return 'local-' + h.toString(16)
}

function jetonLocal() {
  return hachageSimple(MOT_DE_PASSE_DEV + ':bureau')
}

function jetonLocalCaravanes() {
  return hachageSimple(MOT_DE_PASSE_DEV_CARAVANES + ':caravanes')
}

// Code du lien de reçu, mode local seulement : même idée que côté
// serveur (code opaque propre à l'inscription), en plus simple.
function codeRecuLocal(inscription) {
  const tel9 = String(inscription.telephone || '').replace(/\D/g, '').slice(-9)
  let code = ''
  for (let k = 0; k < 5; k++) {
    code += hachageSimple(
      (k * 7919) + ':' + MOT_DE_PASSE_DEV_CARAVANES + ':recu:' + inscription.id + ':' + inscription.caravane_id + ':' + tel9
    ).replace('local-', '').padStart(8, '0')
  }
  return code.slice(0, 40)
}

function aCartePayeeLocal(etat, inscription) {
  const tel9 = String(inscription.telephone || '').replace(/\D/g, '').slice(-9)
  if (tel9.length < 9) return false
  return etat.membres.some(
    (m) => m.carte_payee && String(m.telephone || '').replace(/\D/g, '').slice(-9) === tel9
  )
}

function exigerAuthCaravanes(opts) {
  if (!opts.jetonCaravanes || opts.jetonCaravanes !== jetonLocalCaravanes()) {
    const e = new Error('Accès refusé. Entre le mot de passe des caravanes.')
    e.status = 401
    throw e
  }
}

function jetonLocalCartes() {
  return hachageSimple(MOT_DE_PASSE_DEV_CARTES + ':cartes')
}

function exigerAuthCartes(opts) {
  if (!opts.jetonCartes || opts.jetonCartes !== jetonLocalCartes()) {
    const e = new Error('Accès refusé. Entre le mot de passe des cartes de membres.')
    e.status = 401
    throw e
  }
}

function jetonLocalBudget() {
  return hachageSimple(MOT_DE_PASSE_DEV_BUDGET + ':budget')
}

function exigerAuthBudget(opts) {
  if (!opts.jetonBudget || opts.jetonBudget !== jetonLocalBudget()) {
    const e = new Error('Accès refusé. Entre le mot de passe du budget.')
    e.status = 401
    throw e
  }
}

function avecChauffeur(etat, c) {
  const ch = c.chauffeur_id ? etat.chauffeurs.find((x) => x.id === c.chauffeur_id) : null
  return {
    id: c.id,
    date_depart: c.date_depart,
    heure_depart: c.heure_depart || '08:00',
    destination: c.destination,
    lieu_depart: c.lieu_depart || null,
    numero_wave_responsable: c.numero_wave_responsable,
    montant_fcfa: c.montant_fcfa == null ? null : Number(c.montant_fcfa),
    reduction_carte: c.reduction_carte == null ? 0 : Number(c.reduction_carte),
    nombre_places: c.nombre_places == null ? null : Number(c.nombre_places),
    exemple: !!c.exemple,
    chauffeur: ch ? { prenom: ch.prenom, nom: ch.nom, telephone: ch.telephone } : null
  }
}

function compter(etat, caravane_id) {
  const liste = etat.inscriptions.filter((i) => i.caravane_id === caravane_id && i.statut !== 'désisté')
  const caravane = etat.caravanes.find((c) => c.id === caravane_id)
  return {
    inscrits: liste.length,
    payes: liste.filter((i) => i.statut === 'payé').length,
    places_restantes:
      !caravane || caravane.nombre_places == null
        ? null
        : Math.max(0, Number(caravane.nombre_places) - liste.length)
  }
}

export const local = {
  async appel(nom, opts = {}) {
    const etat = charger()
    const corps = opts.corps || {}
    const params = opts.params || {}

    if (nom === 'login') {
      if (corps.password !== MOT_DE_PASSE_DEV) erreur('Mot de passe incorrect.')
      return { token: jetonLocal() }
    }

    if (nom === 'caravanes-login') {
      if (corps.password !== MOT_DE_PASSE_DEV_CARAVANES) erreur('Mot de passe incorrect.')
      return { token: jetonLocalCaravanes() }
    }

    if (nom === 'cartes-login') {
      if (corps.password !== MOT_DE_PASSE_DEV_CARTES) erreur('Mot de passe incorrect.')
      return { token: jetonLocalCartes() }
    }

    // Cartes de membres (trésorier seulement) : liste limitée à ce qu'il
    // faut pour valider les cartes, et validation du paiement.
    if (nom === 'cartes') {
      exigerAuthCartes(opts)
      const projeter = (m) => ({
        id: m.id,
        prenom: m.prenom,
        nom: m.nom,
        telephone: m.telephone,
        ufr_departement: m.ufr_departement,
        niveau: m.niveau,
        origine: m.origine,
        numero_carte: m.numero_carte || null,
        carte_payee: !!m.carte_payee,
        carte_paiement_declare: !!m.carte_paiement_declare
      })
      if ((opts.methode || 'GET') === 'GET') {
        const q = nettoyerTexte(params.q).toLowerCase()
        let liste = [...etat.membres].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
        if (q) {
          liste = liste.filter(
            (m) =>
              (m.nom + ' ' + m.prenom).toLowerCase().includes(q) ||
              (m.prenom + ' ' + m.nom).toLowerCase().includes(q) ||
              m.telephone.replace(/\s/g, '').includes(q.replace(/\s/g, ''))
          )
        }
        return { membres: liste.map(projeter) }
      }
      if (corps.action === 'carte-payee') {
        const membre = etat.membres.find((m) => m.id === Number(corps.id))
        if (!membre) erreur('Membre introuvable.')
        const payee = corps.payee === true
        if (payee && !membre.numero_carte) membre.numero_carte = prochainNumeroCarteLocal(etat)
        membre.carte_payee = payee
        membre.carte_paiement_declare = false
        sauver(etat)
        return { membre: projeter(membre) }
      }
      erreur('Action inconnue.')
    }

    if (nom === 'caravanes') {
      if ((opts.methode || 'GET') === 'GET') {
        const liste = [...etat.caravanes].sort((a, b) => (a.date_depart < b.date_depart ? -1 : 1))
        if (params.details === '1') {
          exigerAuthCaravanes(opts)
          return {
            caravanes: liste.map((c) => ({
              ...avecChauffeur(etat, c),
              inscriptions: etat.inscriptions
                .filter((i) => i.caravane_id === c.id)
                .map((i) => ({
                  id: i.id,
                  prenom: i.prenom,
                  nom: i.nom,
                  telephone: i.telephone,
                  statut: i.statut,
                  exemple: !!i.exemple,
                  recu_envoye_le: i.recu_envoye_le || null,
                  a_carte_payee: aCartePayeeLocal(etat, i),
                  code_recu: i.statut === 'payé' ? codeRecuLocal(i) : null
                }))
            }))
          }
        }
        const aujourdhui = new Date().toISOString().slice(0, 10)
        return {
          caravanes: liste
            .filter((c) => c.date_depart >= aujourdhui)
            .map((c) => ({
              ...avecChauffeur(etat, c),
              ...compter(etat, c.id),
              // Liste publique : prénom, nom et statut seulement,
              // jamais de numéro de téléphone.
              inscrits_liste: etat.inscriptions
                .filter((i) => i.caravane_id === c.id && i.statut !== 'désisté')
                .map((i) => ({ prenom: i.prenom, nom: i.nom, statut: i.statut }))
            }))
        }
      }
      if ((opts.methode || 'GET') === 'PUT') {
        exigerAuthCaravanes(opts)
        const caravane = etat.caravanes.find((c) => c.id === Number(corps.id))
        if (!caravane) erreur('Caravane introuvable.')
        // Comme côté serveur : on ne touche qu'aux champs présents.
        // nombre_places peut passer sous le nombre d'inscrits : les
        // inscriptions se ferment, personne n'est supprimé.
        const retour = { ok: true }
        if ('reduction_carte' in corps) {
          caravane.reduction_carte = Math.trunc(Number(corps.reduction_carte || 0))
          retour.reduction_carte = caravane.reduction_carte
        }
        if ('nombre_places' in corps) {
          const nombre_places =
            corps.nombre_places === '' || corps.nombre_places == null
              ? null
              : Math.trunc(Number(corps.nombre_places))
          if (nombre_places != null && (!Number.isFinite(nombre_places) || nombre_places < 1)) {
            erreur('Le nombre de places doit être un nombre entier positif, ou vide pour illimité.')
          }
          caravane.nombre_places = nombre_places
          retour.nombre_places = nombre_places
        }
        sauver(etat)
        return retour
      }
      if ((opts.methode || 'GET') === 'DELETE') {
        exigerAuthCaravanes(opts)
        const idSupp = Number(corps.id)
        if (!etat.caravanes.some((c) => c.id === idSupp)) erreur('Caravane introuvable.')
        etat.caravanes = etat.caravanes.filter((c) => c.id !== idSupp)
        etat.inscriptions = etat.inscriptions.filter((i) => i.caravane_id !== idSupp)
        sauver(etat)
        return { ok: true }
      }
      // POST : créer une caravane (mot de passe caravanes)
      exigerAuthCaravanes(opts)
      const date_depart = nettoyerTexte(corps.date_depart)
      const heure_depart = /^\d{2}:\d{2}$/.test(String(corps.heure_depart || '')) ? corps.heure_depart : '08:00'
      const destination = nettoyerTexte(corps.destination)
      const lieu_depart = nettoyerTexte(corps.lieu_depart) || lieuDepartParDefaut(destination)
      const numero_wave = nettoyerTexte(corps.numero_wave_responsable)
      const montant_fcfa =
        corps.montant_fcfa === '' || corps.montant_fcfa == null ? null : Math.trunc(Number(corps.montant_fcfa))
      if (!date_depart || !destination || !numero_wave) erreur('Date, destination et numéro Wave sont obligatoires.')
      if (montant_fcfa != null && (!Number.isFinite(montant_fcfa) || montant_fcfa < 0)) {
        erreur('Le montant doit être un nombre positif, en FCFA.')
      }
      const nombre_places =
        corps.nombre_places === '' || corps.nombre_places == null ? null : Math.trunc(Number(corps.nombre_places))
      if (nombre_places != null && (!Number.isFinite(nombre_places) || nombre_places < 1)) {
        erreur('Le nombre de places doit être un nombre entier positif, ou vide pour illimité.')
      }
      let chauffeur_id = corps.chauffeur_id ? Number(corps.chauffeur_id) : null
      if (corps.nouveau_chauffeur && nettoyerTexte(corps.nouveau_chauffeur.nom)) {
        const nc = corps.nouveau_chauffeur
        if (!nettoyerTexte(nc.prenom) || !nettoyerTexte(nc.telephone)) erreur('Prénom et numéro du nouveau chauffeur sont obligatoires.')
        chauffeur_id = etat.seq.chauffeur++
        etat.chauffeurs.push({
          id: chauffeur_id,
          prenom: nettoyerTexte(nc.prenom),
          nom: nettoyerTexte(nc.nom),
          telephone: nettoyerTexte(nc.telephone),
          exemple: false
        })
      }
      const id = etat.seq.caravane++
      etat.caravanes.push({ id, date_depart, heure_depart, destination, lieu_depart: lieu_depart || null, chauffeur_id, numero_wave_responsable: numero_wave, montant_fcfa, nombre_places, reduction_carte: Math.trunc(Number(corps.reduction_carte || 0)), exemple: false })
      sauver(etat)
      return { caravane: avecChauffeur(etat, etat.caravanes.find((c) => c.id === id)) }
    }

    if (nom === 'recu') {
      const code = nettoyerTexte(params.code).toLowerCase()
      const inscription = etat.inscriptions.find(
        (i) => i.statut === 'payé' && codeRecuLocal(i) === code
      )
      if (!inscription) {
        const e = new Error('Reçu introuvable. Vérifie le lien reçu par WhatsApp, ou contacte le bureau.')
        e.status = 404
        throw e
      }
      const caravane = etat.caravanes.find((c) => c.id === inscription.caravane_id)
      const montant = caravane.montant_fcfa == null ? null : Number(caravane.montant_fcfa)
      const reductionBrute = Number(caravane.reduction_carte || 0)
      const reduction =
        aCartePayeeLocal(etat, inscription) && montant != null && reductionBrute > 0 && montant > reductionBrute
          ? reductionBrute
          : 0
      const tel9 = String(inscription.telephone || '').replace(/\D/g, '').slice(-9)
      return {
        recu: {
          prenom: inscription.prenom,
          nom: inscription.nom,
          destination: caravane.destination,
          date_depart: caravane.date_depart,
          heure_depart: caravane.heure_depart || '08:00',
          lieu_depart: caravane.lieu_depart || lieuDepartParDefaut(caravane.destination),
          montant_paye: montant == null ? null : montant - reduction,
          reduction_carte: reduction,
          telephone_masque: tel9.length >= 9 ? tel9.slice(0, 2) + ' *** ** ' + tel9.slice(-2) : '—'
        }
      }
    }

    if (nom === 'inscriptions') {
      if (corps.action === 'inscrire') {
        // Champ piège anti-spam (honeypot), comme côté serveur.
        if (nettoyerTexte(corps.site_web)) erreur('Une erreur est survenue.')
        const caravane_id = Number(corps.caravane_id)
        const prenom = nettoyerTexte(corps.prenom)
        const nom = nettoyerTexte(corps.nom)
        const telephone = nettoyerTexte(corps.telephone)
        if (!caravane_id || !prenom || !nom || !telephone) erreur('Prénom, nom et numéro de téléphone sont obligatoires.')
        if (telephone.replace(/\D/g, '').length < 9) erreur('Le numéro de téléphone semble incomplet.')
        const caravane = etat.caravanes.find((c) => c.id === caravane_id)
        if (!caravane) erreur('Caravane introuvable.')
        const existante = etat.inscriptions.find(
          (i) => i.caravane_id === caravane_id && i.telephone === telephone && i.statut !== 'désisté'
        )
        if (existante) erreur('Ce numéro est déjà inscrit à cette caravane.')
        if (caravane.nombre_places != null && compter(etat, caravane_id).inscrits >= Number(caravane.nombre_places)) {
          erreur('Caravane complète : toutes les places sont prises. Contacte le bureau si tu as un problème.')
        }
        const ancienne = etat.inscriptions.find(
          (i) => i.caravane_id === caravane_id && i.telephone === telephone && i.statut === 'désisté'
        )
        if (ancienne) {
          ancienne.statut = 'inscrit'
          ancienne.prenom = prenom
          ancienne.nom = nom
          sauver(etat)
          return { inscription: ancienne }
        }
        const id = etat.seq.inscription++
        const inscription = { id, caravane_id, prenom, nom, telephone, statut: 'inscrit', exemple: false }
        etat.inscriptions.push(inscription)
        sauver(etat)
        return { inscription }
      }
      if (corps.action === 'desister') {
        const caravane_id = Number(corps.caravane_id)
        const telephone = nettoyerTexte(corps.telephone)
        const caravane = etat.caravanes.find((c) => c.id === caravane_id)
        if (!caravane) erreur('Caravane introuvable.')
        // Règle des désistements : fermés quand il reste moins de 24 heures
        // avant le départ, pour ne pas porter préjudice à la caravane.
        if (!desistementOuvert(caravane)) {
          erreur('Les désistements sont fermés : la caravane part dans moins de 24 heures. Contacte le bureau.')
        }
        const inscription = etat.inscriptions.find(
          (i) => i.caravane_id === caravane_id && i.telephone === telephone && i.statut !== 'désisté'
        )
        if (!inscription) erreur('Aucune inscription trouvée avec ce numéro pour cette caravane.')
        inscription.statut = 'désisté'
        sauver(etat)
        return { ok: true }
      }
      if (corps.action === 'marquer-recu-envoye') {
        exigerAuthCaravanes(opts)
        const inscription = etat.inscriptions.find((i) => i.id === Number(corps.inscription_id))
        if (!inscription || inscription.statut !== 'payé') {
          erreur('Reçu non marqué : cette personne n’est pas marquée payée.')
        }
        inscription.recu_envoye_le = new Date().toISOString()
        sauver(etat)
        return { ok: true, recu_envoye_le: inscription.recu_envoye_le }
      }
      if (corps.action === 'marquer-paye' || corps.action === 'remettre-en-attente' || corps.action === 'retirer') {
        exigerAuthCaravanes(opts)
        const inscription = etat.inscriptions.find((i) => i.id === Number(corps.inscription_id))
        if (!inscription) erreur('Inscription introuvable.')
        inscription.statut =
          corps.action === 'marquer-paye' ? 'payé' :
          corps.action === 'remettre-en-attente' ? 'inscrit' : 'désisté'
        sauver(etat)
        return { inscription }
      }
      erreur('Action inconnue.')
    }

    if (nom === 'membres') {
      exigerAuth(opts)
      if ((opts.methode || 'GET') === 'GET') {
        const q = nettoyerTexte(params.q).toLowerCase()
        let liste = [...etat.membres].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
        if (q) {
          liste = liste.filter(
            (m) =>
              (m.nom + ' ' + m.prenom).toLowerCase().includes(q) ||
              (m.prenom + ' ' + m.nom).toLowerCase().includes(q) ||
              m.telephone.replace(/\s/g, '').includes(q.replace(/\s/g, ''))
          )
        }
        return { membres: liste }
      }
      // Statut boursier : vrai, faux, ou null (non renseigné). Le bureau
      // le définit pour chaque membre, dans le formulaire d'ajout et
      // de modification.
      const boursier =
        corps.boursier === true || corps.boursier === 'true'
          ? true
          : corps.boursier === false || corps.boursier === 'false'
            ? false
            : null
      if ((opts.methode || 'GET') === 'PUT') {
        const membre = etat.membres.find((m) => m.id === Number(corps.id))
        if (!membre) erreur('Membre introuvable.')
        const prenom = nettoyerTexte(corps.prenom)
        const nom = nettoyerTexte(corps.nom)
        const telephone = nettoyerTexte(corps.telephone)
        const ufr_departement = nettoyerTexte(corps.ufr_departement)
        const niveau = nettoyerTexte(corps.niveau)
        const origine = nettoyerTexte(corps.origine)
        if (!prenom || !nom || !telephone || !ufr_departement || !niveau || !origine) {
          erreur('Prénom, nom, téléphone, filière, niveau et origine sont obligatoires.')
        }
        membre.prenom = prenom
        membre.nom = nom
        membre.telephone = telephone
        membre.telephone_parent = nettoyerTexte(corps.telephone_parent)
        membre.ufr_departement = ufr_departement
        membre.niveau = niveau
        membre.origine = origine
        membre.boursier = boursier
        sauver(etat)
        return { membre }
      }
      // Marquer la carte de membre payée (ou remettre en attente).
      if (corps.action === 'carte-payee') {
        const membreTrouve = etat.membres.find((m) => m.id === Number(corps.id))
        if (!membreTrouve) erreur('Membre introuvable.')
        const payee = corps.payee === true || corps.payee === 'true'
        if (payee && !membreTrouve.numero_carte) membreTrouve.numero_carte = prochainNumeroCarteLocal(etat)
        membreTrouve.carte_payee = payee
        membreTrouve.carte_paiement_declare = false
        sauver(etat)
        return { membre: membreTrouve }
      }
      const membre = {
        id: etat.seq.membre++,
        prenom: nettoyerTexte(corps.prenom),
        nom: nettoyerTexte(corps.nom),
        telephone: nettoyerTexte(corps.telephone),
        telephone_parent: nettoyerTexte(corps.telephone_parent),
        ufr_departement: nettoyerTexte(corps.ufr_departement),
        niveau: nettoyerTexte(corps.niveau),
        origine: nettoyerTexte(corps.origine),
        boursier,
        numero_carte: prochainNumeroCarteLocal(etat),
        carte_payee: false,
        carte_paiement_declare: false,
        exemple: false
      }
      if (!membre.prenom || !membre.nom || !membre.telephone || !membre.ufr_departement || !membre.niveau || !membre.origine) {
        erreur('Prénom, nom, téléphone, filière, niveau et origine sont obligatoires.')
      }
      etat.membres.push(membre)
      sauver(etat)
      return { membre }
    }

    if (nom === 'parrainage') {
      exigerAuth(opts)
      const projeter = (m) => {
        const parrain = m.parrain_telephone
          ? etat.membres.find(
              (x) => String(x.telephone).replace(/\s/g, '') === String(m.parrain_telephone).replace(/\s/g, '')
            )
          : null
        return {
          id: m.id,
          prenom: m.prenom,
          nom: m.nom,
          telephone: m.telephone,
          ufr_departement: m.ufr_departement,
          niveau: m.niveau,
          parrain_telephone: m.parrain_telephone || null,
          parrain_prenom: parrain ? parrain.prenom : null,
          parrain_nom: parrain ? parrain.nom : null
        }
      }
      if ((opts.methode || 'GET') === 'GET') {
        const liste = [...etat.membres].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
        return { membres: liste.map(projeter) }
      }
      // Tirage au sort (loterie équilibrée) : on enregistre d'un coup
      // les paires fabriquées par tirerAuSort. On vérifie toutes les
      // paires d'abord, puis on enregistre tout : soit tout est
      // enregistré, soit rien.
      if (corps.action === 'generer') {
        const paires = corps.paires
        if (!Array.isArray(paires) || paires.length === 0) erreur('Aucune paire à enregistrer.')
        const verifiees = paires.map((paire) => {
          const filleul = etat.membres.find((m) => m.id === Number(paire.filleul_id || paire.id))
          if (!filleul) erreur('Filleul introuvable.')
          const telPropre = nettoyerTexte(paire.parrain_telephone).replace(/\s/g, '')
          if (!telPropre) erreur('Choisis un parrain dans la liste.')
          const parrain = etat.membres.find((x) => String(x.telephone).replace(/\s/g, '') === telPropre)
          if (!parrain) erreur('Ce parrain n’est pas dans la liste des membres.')
          if (String(parrain.telephone).replace(/\s/g, '') === String(filleul.telephone).replace(/\s/g, '')) {
            erreur('Un membre ne peut pas être son propre parrain.')
          }
          // Seuls les membres en L1 peuvent avoir un parrain.
          if (filleul.niveau !== 'L1') erreur('Seuls les membres en L1 peuvent avoir un parrain.')
          if (!['L2', 'L3', 'M1', 'M2'].includes(parrain.niveau)) {
            erreur('Le parrain doit être en L2, L3, M1 ou M2.')
          }
          return { filleul, parrain }
        })
        const enregistrees = verifiees.map(({ filleul, parrain }) => {
          filleul.parrain_telephone = parrain.telephone
          return {
            filleul_id: filleul.id,
            filleul_prenom: filleul.prenom,
            filleul_nom: filleul.nom,
            parrain_prenom: parrain.prenom,
            parrain_nom: parrain.nom,
            parrain_telephone: parrain.telephone
          }
        })
        sauver(etat)
        return { paires: enregistrees }
      }
      const filleul = etat.membres.find((m) => m.id === Number(corps.filleul_id || corps.id))
      if (!filleul) erreur('Filleul introuvable.')
      if (corps.action === 'retirer') {
        filleul.parrain_telephone = null
        sauver(etat)
        return { membre: projeter(filleul) }
      }
      if (corps.action === 'definir') {
        const telPropre = nettoyerTexte(corps.parrain_telephone).replace(/\s/g, '')
        if (!telPropre) erreur('Choisis un parrain dans la liste.')
        const parrain = etat.membres.find((x) => String(x.telephone).replace(/\s/g, '') === telPropre)
        if (!parrain) erreur('Ce parrain n’est pas dans la liste des membres.')
        // Les parrains sont en L2, L3, M1 ou M2 : les L1 sont des filleuls.
        if (!['L2', 'L3', 'M1', 'M2'].includes(parrain.niveau)) {
          erreur('Le parrain doit être en L2, L3, M1 ou M2.')
        }
        if (String(parrain.telephone).replace(/\s/g, '') === String(filleul.telephone).replace(/\s/g, '')) {
          erreur('Un membre ne peut pas être son propre parrain.')
        }
        // Seuls les membres en L1 peuvent avoir un parrain.
        if (filleul.niveau !== 'L1') erreur('Seuls les membres en L1 peuvent avoir un parrain.')
        filleul.parrain_telephone = parrain.telephone
        sauver(etat)
        return {
          membre: projeter(filleul),
          parrain: { prenom: parrain.prenom, nom: parrain.nom, telephone: parrain.telephone }
        }
      }
      erreur('Action inconnue.')
    }

    if (nom === 'chauffeurs') {
      exigerAuth(opts)
      if ((opts.methode || 'GET') === 'GET') {
        const q = nettoyerTexte(params.q).toLowerCase()
        let liste = [...etat.chauffeurs].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
        if (q) {
          liste = liste.filter(
            (c) =>
              (c.nom + ' ' + c.prenom).toLowerCase().includes(q) ||
              (c.prenom + ' ' + c.nom).toLowerCase().includes(q) ||
              c.telephone.replace(/\s/g, '').includes(q.replace(/\s/g, ''))
          )
        }
        return { chauffeurs: liste }
      }
      if ((opts.methode || 'GET') === 'DELETE') {
        const id = Number(corps.id)
        const avant = etat.chauffeurs.length
        etat.chauffeurs = etat.chauffeurs.filter((c) => c.id !== id)
        if (etat.chauffeurs.length === avant) erreur('Chauffeur introuvable.')
        // Comme en base (ON DELETE SET NULL) : les caravanes liées
        // sont conservées, sans chauffeur désigné.
        for (const c of etat.caravanes) {
          if (c.chauffeur_id === id) c.chauffeur_id = null
        }
        sauver(etat)
        return { ok: true }
      }
      const chauffeur = {
        id: etat.seq.chauffeur++,
        prenom: nettoyerTexte(corps.prenom),
        nom: nettoyerTexte(corps.nom),
        telephone: nettoyerTexte(corps.telephone),
        exemple: false
      }
      if (!chauffeur.prenom || !chauffeur.nom || !chauffeur.telephone) erreur('Prénom, nom et numéro sont obligatoires.')
      etat.chauffeurs.push(chauffeur)
      sauver(etat)
      return { chauffeur }
    }

    if (nom === 'bureau') {
      // GET : public, tout le monde peut voir l'organigramme.
      // Les anciens sont renvoyés séparément, sans photo.
      if ((opts.methode || 'GET') === 'GET') {
        const liste = [...etat.bureau].sort((a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom, 'fr'))
        const actuel = (m) => ({ ...m, ancien: !!m.ancien })
        // Le téléphone ne sort en public que pour le président ; pour
        // les anciens, on ne le renvoie jamais.
        const anciens = liste.filter((m) => m.ancien).map((m) => ({ ...actuel(m), photo: '', telephone: '' }))
        return { bureau: liste.filter((m) => !m.ancien).map(actuel), anciens }
      }
      exigerAuth(opts)
      if ((opts.methode || 'GET') === 'POST') {
        // Passer un membre aux anciens : son nom et son poste sont gardés,
        // mais sa photo est supprimée pour libérer de l'espace.
        if (corps.action === 'passer-ancien') {
          const membre = etat.bureau.find((b) => b.id === Number(corps.id))
          if (!membre) erreur('Membre du bureau introuvable.')
          membre.ancien = true
          membre.photo = ''
          membre.telephone = ''
          sauver(etat)
          return { membre: { ...membre } }
        }
        const membre = {
          id: etat.seq.bureau++,
          prenom: nettoyerTexte(corps.prenom),
          nom: nettoyerTexte(corps.nom),
          poste: nettoyerTexte(corps.poste),
          photo: String(corps.photo || ''),
          telephone: nettoyerTexte(corps.telephone),
          ordre: Number.isFinite(Number(corps.ordre)) ? Math.trunc(Number(corps.ordre)) : 0,
          ancien: false,
          exemple: false
        }
        if (!membre.prenom || !membre.nom || !membre.poste) erreur('Prénom, nom et poste sont obligatoires.')
        if (membre.photo && !membre.photo.startsWith('data:image/')) erreur('La photo doit être une image.')
        etat.bureau.push(membre)
        sauver(etat)
        return { membre }
      }
      if (opts.methode === 'PUT') {
        const membre = etat.bureau.find((b) => b.id === Number(corps.id))
        if (!membre) erreur('Membre du bureau introuvable.')
        const prenom = nettoyerTexte(corps.prenom)
        const nom = nettoyerTexte(corps.nom)
        const poste = nettoyerTexte(corps.poste)
        if (!prenom || !nom || !poste) erreur('Prénom, nom et poste sont obligatoires.')
        const photo = String(corps.photo || '')
        if (photo && !photo.startsWith('data:image/')) erreur('La photo doit être une image.')
        membre.prenom = prenom
        membre.nom = nom
        membre.poste = poste
        membre.photo = photo
        membre.telephone = nettoyerTexte(corps.telephone)
        membre.ordre = Number.isFinite(Number(corps.ordre)) ? Math.trunc(Number(corps.ordre)) : 0
        sauver(etat)
        return { membre }
      }
      if (opts.methode === 'DELETE') {
        etat.bureau = etat.bureau.filter((b) => b.id !== Number(corps.id))
        sauver(etat)
        return { ok: true }
      }
      erreur('Méthode inconnue.')
    }

    if (nom === 'cotisations') {
      exigerAuth(opts)
      const mois = nettoyerTexte(params.mois)
      if ((opts.methode || 'GET') === 'GET') {
        if (!/^\d{4}-\d{2}$/.test(mois)) erreur('Mois invalide. Utilise le format AAAA-MM, ex : 2026-11.')
        const membres = [...etat.membres]
          .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
          .map((m) => {
            const cot = etat.cotisations.find((c) => c.membre_id === m.id && c.mois === mois)
            return { id: m.id, prenom: m.prenom, nom: m.nom, telephone: m.telephone, statut: cot ? cot.statut : 'en_attente', montant_fcfa: 500 }
          })
        const payes = membres.filter((m) => m.statut === 'paye')
        return {
          mois,
          membres,
          total_membres: membres.length,
          payes: payes.length,
          total_collecte: payes.length * 500
        }
      }
      // POST : marquer payé ou remettre en attente.
      const membre_id = Number(corps.membre_id)
      const statut = nettoyerTexte(corps.statut)
      if (!membre_id || !/^\d{4}-\d{2}$/.test(nettoyerTexte(corps.mois))) {
        erreur('Membre et mois (AAAA-MM) sont obligatoires.')
      }
      if (statut !== 'paye' && statut !== 'en_attente') erreur('Statut invalide.')
      if (!etat.membres.find((m) => m.id === membre_id)) erreur('Membre introuvable.')
      let cot = etat.cotisations.find((c) => c.membre_id === membre_id && c.mois === nettoyerTexte(corps.mois))
      if (cot) {
        cot.statut = statut
      } else {
        cot = { id: etat.seq.cotisation++, membre_id, mois: nettoyerTexte(corps.mois), montant_fcfa: 500, statut }
        etat.cotisations.push(cot)
      }
      sauver(etat)
      return { cotisation: { membre_id: cot.membre_id, mois: cot.mois, montant_fcfa: cot.montant_fcfa, statut: cot.statut } }
    }

    if (nom === 'dons') {
      if ((opts.methode || 'GET') === 'GET') {
        const restants = (don) => {
          const attribues = etat.inscriptions_tickets.filter((i) => i.don_id === don.id && i.statut === 'attribue').length
          return Math.max(0, Number(don.nombre_tickets || 0) - attribues)
        }
        const ligne = (don) => ({
          id: don.id,
          titre: don.titre,
          description: don.description || '',
          nombre_tickets: Number(don.nombre_tickets || 0),
          tickets_restants: restants(don),
          lieu_retrait: don.lieu_retrait,
          statut: don.statut,
          exemple: !!don.exemple
        })
        const liste = [...etat.dons_tickets].sort((a, b) => b.id - a.id)
        if (params.details === '1') {
          exigerAuth(opts)
          // Tri automatique côté serveur : les non-boursiers d'abord,
          // puis les non renseignés (NULL), puis les boursiers.
          const rang = (i) => (i.boursier === false ? 0 : i.boursier == null ? 1 : 2)
          const trier = (a, b) => rang(a) - rang(b) || a.id - b.id
          return {
            dons: liste.map((d) => ({
              ...ligne(d),
              inscrits: etat.inscriptions_tickets.filter((i) => i.don_id === d.id).sort(trier)
            }))
          }
        }
        return { dons: liste.filter((d) => d.statut === 'ouvert').map(ligne) }
      }
      exigerAuth(opts)
      if ((opts.methode || 'GET') === 'POST') {
        const titre = nettoyerTexte(corps.titre)
        const description = nettoyerTexte(corps.description)
        const nombre_tickets = Math.trunc(Number(corps.nombre_tickets))
        const lieu_retrait = nettoyerTexte(corps.lieu_retrait)
        if (!titre || !lieu_retrait) erreur('Le titre et le lieu de retrait sont obligatoires.')
        if (!Number.isFinite(nombre_tickets) || nombre_tickets < 1) erreur('Le nombre de tickets doit être au moins 1.')
        const don = { id: etat.seq.don++, titre, description, nombre_tickets, lieu_retrait, statut: 'ouvert', exemple: false }
        etat.dons_tickets.push(don)
        sauver(etat)
        return { don: { ...don, tickets_restants: nombre_tickets } }
      }
      if (opts.methode === 'PUT') {
        const don = etat.dons_tickets.find((d) => d.id === Number(corps.id))
        if (!don) erreur('Campagne introuvable.')
        const statut = nettoyerTexte(corps.statut)
        if (statut !== 'ouvert' && statut !== 'ferme') erreur('Statut invalide.')
        don.statut = statut
        sauver(etat)
        const attribues = etat.inscriptions_tickets.filter((i) => i.don_id === don.id && i.statut === 'attribue').length
        return { don: { ...don, tickets_restants: Math.max(0, Number(don.nombre_tickets || 0) - attribues) } }
      }
      erreur('Méthode inconnue.')
    }

    if (nom === 'inscriptions_tickets') {
      if (corps.action === 'attribuer' || corps.action === 'refuser') {
        exigerAuth(opts)
        const inscription = etat.inscriptions_tickets.find((i) => i.id === Number(corps.id))
        if (!inscription) erreur('Inscription introuvable.')
        if (corps.action === 'attribuer') {
          if (inscription.statut !== 'inscrit') erreur('Cette demande a déjà été traitée.')
          const don = etat.dons_tickets.find((d) => d.id === inscription.don_id)
          if (!don) erreur('Campagne introuvable.')
          const attribues = etat.inscriptions_tickets.filter((i) => i.don_id === don.id && i.statut === 'attribue').length
          if (attribues >= Number(don.nombre_tickets)) erreur('Il n’y a plus de tickets pour cette campagne.')
          inscription.statut = 'attribue'
          sauver(etat)
          return { inscription }
        }
        if (inscription.statut !== 'inscrit') erreur('Inscription introuvable ou déjà traitée.')
        inscription.statut = 'refuse'
        sauver(etat)
        return { inscription }
      }
      // Inscription publique à une campagne de dons.
      if (nettoyerTexte(corps.site_web)) erreur('Une erreur est survenue.')
      const don_id = Number(corps.don_id)
      const prenom = nettoyerTexte(corps.prenom)
      const nom = nettoyerTexte(corps.nom)
      const telephone = nettoyerTexte(corps.telephone)
      if (!don_id || !prenom || !nom || !telephone) erreur('Prénom, nom et numéro de téléphone sont obligatoires.')
      if (telephone.replace(/\D/g, '').length < 9) erreur('Le numéro de téléphone semble incomplet.')
      const don = etat.dons_tickets.find((d) => d.id === don_id)
      if (!don) erreur('Campagne introuvable.')
      if (don.statut !== 'ouvert') erreur('Cette campagne de dons est fermée.')
      const attribues = etat.inscriptions_tickets.filter((i) => i.don_id === don_id && i.statut === 'attribue').length
      if (attribues >= Number(don.nombre_tickets)) erreur('Il n’y a plus de tickets pour cette campagne.')
      // Statut boursier : rempli TOUT SEUL par le site. On cherche le numéro
      // de téléphone dans la liste des membres et on copie son statut
      // (vrai, faux, ou NULL si la personne n'est pas membre ou si son
      // statut n'est pas renseigné). On ne demande JAMAIS « Es-tu
      // boursier ? » dans ce formulaire.
      const telPropre = telephone.replace(/\s/g, '')
      const membreTrouve = etat.membres.find((m) => String(m.telephone).replace(/\s/g, '') === telPropre)
      const boursier = membreTrouve ? (membreTrouve.boursier == null ? null : !!membreTrouve.boursier) : null
      const existante = etat.inscriptions_tickets.find(
        (i) => i.don_id === don_id && i.telephone === telephone && i.statut !== 'refuse'
      )
      if (existante) erreur('Ce numéro est déjà inscrit pour cette campagne de dons.')
      const ancienne = etat.inscriptions_tickets.find(
        (i) => i.don_id === don_id && i.telephone === telephone && i.statut === 'refuse'
      )
      if (ancienne) {
        ancienne.prenom = prenom
        ancienne.nom = nom
        ancienne.boursier = boursier
        ancienne.statut = 'inscrit'
        sauver(etat)
        return { inscription: ancienne }
      }
      const inscription = { id: etat.seq.inscription_ticket++, don_id, prenom, nom, telephone, boursier, statut: 'inscrit' }
      etat.inscriptions_tickets.push(inscription)
      sauver(etat)
      return { inscription }
    }

    if (nom === 'budget-login') {
      if (corps.password !== MOT_DE_PASSE_DEV_BUDGET) erreur('Mot de passe incorrect.')
      return { token: jetonLocalBudget() }
    }

    // Budget de l'amicale : cotisations + cartes + entrées manuelles.
    // Caravanes hors budget (argent du chauffeur), détail au prix réel
    // avec réduction carte, jamais additionné au solde. Lignes manuelles
    // entrée/sortie modifiables et supprimables.
    if (nom === 'budget') {
      exigerAuthBudget(opts)
      const categories = ['Carburant', 'Chauffeur', 'Aide sociale', 'Impression', 'Événement', 'Don', 'Subvention', 'Ajustement', 'Correction', 'Autre']
      const validerLigne = () => {
        const date = nettoyerTexte(corps.date)
        const libelle = nettoyerTexte(corps.libelle)
        const montant = Number(corps.montant_fcfa)
        let categorie = nettoyerTexte(corps.categorie) || 'Autre'
        if (!categories.includes(categorie)) categorie = 'Autre'
        const type = corps.type === 'entree' ? 'entree' : 'sortie'
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) erreur('Date invalide. Utilise le format AAAA-MM-JJ.')
        if (!libelle || libelle.length > 120) erreur('Le motif est obligatoire (120 caractères au maximum).')
        if (!Number.isInteger(montant) || montant <= 0) erreur('Le montant doit être un nombre entier supérieur à 0.')
        return { date, libelle, montant, categorie, type }
      }
      if ((opts.methode || 'GET') === 'GET') {
        const cotisations = etat.cotisations.filter((c) => c.statut === 'paye')
        const cartesN = etat.membres.filter((m) => m.carte_payee).length
        const prixReel = (i, c) => {
          const montant = Number(c?.montant_fcfa || 0)
          const reduction = Number(c?.reduction_carte || 0)
          const tel = String(i.telephone || '').replace(/\D/g, '')
          const aCarte = tel.length >= 9 && etat.membres.some((m) => m.carte_payee && String(m.telephone || '').replace(/\D/g, '').slice(-9) === tel.slice(-9))
          return Math.max(0, montant - (reduction > 0 && aCarte ? Math.min(reduction, montant) : 0))
        }
        const detail = etat.caravanes.map((c) => {
          const ins = etat.inscriptions.filter((i) => i.caravane_id === c.id)
          const actifs = ins.filter((i) => i.statut === 'inscrit' || i.statut === 'payé')
          const payes = ins.filter((i) => i.statut === 'payé')
          const attendu = actifs.reduce((sum, i) => sum + prixReel(i, c), 0)
          const collecte = payes.reduce((sum, i) => sum + prixReel(i, c), 0)
          return { id: c.id, destination: c.destination, date_depart: c.date_depart, montant_fcfa: c.montant_fcfa ?? null,
            reduction_carte: Number(c.reduction_carte || 0), inscrits: actifs.length, payes: payes.length,
            attendu, collecte, reductions: payes.reduce((sum, i) => sum + (Number(c.montant_fcfa || 0) - prixReel(i, c)), 0),
            reste: attendu - collecte }
        })
        const lignes = [...etat.depenses].sort((a, b) => b.date_depense.localeCompare(a.date_depense) || b.id - a.id)
          .map((d) => ({ id: d.id, date: d.date_depense, libelle: d.libelle, categorie: d.categorie, type: d.type || 'sortie', montant_fcfa: Number(d.montant_fcfa) }))
        const manuelles = lignes.filter((d) => d.type === 'entree').reduce((sum, d) => sum + d.montant_fcfa, 0)
        const sorties = lignes.filter((d) => d.type !== 'entree').reduce((sum, d) => sum + d.montant_fcfa, 0)
        const entrees = {
          cotisations: cotisations.reduce((sum, c) => sum + Number(c.montant_fcfa || 0), 0), cotisations_n: cotisations.length,
          cartes: cartesN * 1000, cartes_n: cartesN,
          manuelles
        }
        entrees.total = entrees.cotisations + entrees.cartes + manuelles
        const caravanes_hors_budget = {
          collecte: detail.reduce((sum, c) => sum + c.collecte, 0),
          attendu: detail.reduce((sum, c) => sum + c.attendu, 0),
          reductions: detail.reduce((sum, c) => sum + c.reductions, 0)
        }
        caravanes_hors_budget.reste = caravanes_hors_budget.attendu - caravanes_hors_budget.collecte
        return { entrees, caravanes: detail, caravanes_hors_budget, depenses: lignes, lignes, total_depenses: sorties, solde: entrees.total - sorties }
      }
      if (corps.action === 'ajouter') {
        const v = validerLigne()
        const depense = { id: etat.seq.depense++, date_depense: v.date, libelle: v.libelle, categorie: v.categorie, type: v.type, montant_fcfa: v.montant }
        etat.depenses.push(depense); sauver(etat)
        const ligne = { id: depense.id, date: v.date, libelle: v.libelle, categorie: v.categorie, type: v.type, montant_fcfa: v.montant }
        return { depense: ligne, ligne }
      }
      if (corps.action === 'modifier') {
        const v = validerLigne()
        const d = etat.depenses.find((x) => x.id === Number(corps.id))
        if (!d) erreur('Ligne introuvable.')
        Object.assign(d, { date_depense: v.date, libelle: v.libelle, categorie: v.categorie, type: v.type, montant_fcfa: v.montant })
        sauver(etat)
        const ligne = { id: d.id, date: v.date, libelle: v.libelle, categorie: v.categorie, type: v.type, montant_fcfa: v.montant }
        return { depense: ligne, ligne }
      }
      if (corps.action === 'supprimer') {
        const index = etat.depenses.findIndex((d) => d.id === Number(corps.id))
        if (index < 0) erreur('Ligne introuvable.')
        etat.depenses.splice(index, 1); sauver(etat)
        return { supprime: true }
      }
      erreur('Action inconnue.')
    }

    if (nom === 'parametres') {
      if ((opts.methode || 'GET') === 'GET') {
        return { numero_wave_tresorier: etat.parametres.numero_wave_tresorier || '' }
      }
      exigerAuth(opts)
      const numero = nettoyerTexte(corps.numero_wave_tresorier)
      if (numero && numero.replace(/\D/g, '').length < 9) erreur('Le numéro de téléphone semble incomplet.')
      etat.parametres.numero_wave_tresorier = numero
      sauver(etat)
      return { numero_wave_tresorier: numero }
    }

    if (nom === 'ma-carte') {
      // Déclarer son paiement : le membre apparaît en haut de l'onglet
      // « Cartes de membres » du bureau, pour que le trésorier le valide.
      if (corps.action === 'declarer-paiement') {
        const trouve = etat.membres.find((m) => m.id === Number(corps.id))
        if (!trouve || trouve.carte_payee) erreur('Membre introuvable ou carte déjà payée.')
        trouve.carte_paiement_declare = true
        sauver(etat)
        return {
          membre: {
            id: trouve.id,
            prenom: trouve.prenom,
            nom: trouve.nom,
            numero_carte: trouve.numero_carte || null,
            carte_payee: !!trouve.carte_payee,
            carte_paiement_declare: true,
            ufr_departement: trouve.ufr_departement,
            niveau: trouve.niveau
          }
        }
      }
      // Recherche par nom (le numéro de téléphone peut changer, le nom non).
      const prenom = nettoyerTexte(corps.prenom).toLowerCase()
      const nomRecherche = nettoyerTexte(corps.nom).toLowerCase()
      if (prenom.length < 2 || nomRecherche.length < 2) erreur('Écris ton prénom et ton nom en entier.')
      const trouves = etat.membres
        .filter(
          (m) =>
            String(m.prenom).toLowerCase().includes(prenom) &&
            String(m.nom).toLowerCase().includes(nomRecherche)
        )
        .slice(0, 10)
        .map((m) => ({
          id: m.id,
          prenom: m.prenom,
          nom: m.nom,
          numero_carte: m.numero_carte || null,
          carte_payee: !!m.carte_payee,
          carte_paiement_declare: !!m.carte_paiement_declare,
          ufr_departement: m.ufr_departement,
          niveau: m.niveau
        }))
      return { membres: trouves }
    }

    if (nom === 'mon-parrain') {
      // Recherche par nom, comme « Ma carte ». On renvoie le parrain
      // (prénom, nom, téléphone) ou parrain null si aucun parrain
      // n'est attribué. Ni le numéro du filleul, ni le numéro du
      // parent, ni le statut boursier ne sortent.
      const prenom = nettoyerTexte(corps.prenom).toLowerCase()
      const nomRecherche = nettoyerTexte(corps.nom).toLowerCase()
      if (prenom.length < 2 || nomRecherche.length < 2) erreur('Écris ton prénom et ton nom en entier.')
      const trouverParrain = (m) => {
        if (!m.parrain_telephone) return null
        const telPropre = String(m.parrain_telephone).replace(/\s/g, '')
        const p = etat.membres.find((x) => String(x.telephone).replace(/\s/g, '') === telPropre)
        return p ? { prenom: p.prenom, nom: p.nom, telephone: p.telephone } : null
      }
      const trouves = etat.membres
        .filter(
          (m) =>
            String(m.prenom).toLowerCase().includes(prenom) &&
            String(m.nom).toLowerCase().includes(nomRecherche)
        )
        .slice(0, 10)
        .map((m) => ({
          id: m.id,
          prenom: m.prenom,
          nom: m.nom,
          ufr_departement: m.ufr_departement,
          niveau: m.niveau,
          parrain: trouverParrain(m)
        }))
      return { membres: trouves }
    }

    if (nom === 'verifier-carte') {
      // Vérifier une carte : réservé au bureau (jeton du bureau
      // obligatoire). On contrôle son numéro dans la base. On ne
      // renvoie que le prénom, le nom, le numéro et si elle est payée.
      exigerAuth(opts)
      const numero = nettoyerTexte(params.numero).toUpperCase().replace(/\s+/g, '')
      if (!numero) erreur('Numéro de carte manquant.')
      const trouve = etat.membres.find((m) => (m.numero_carte || '').toUpperCase() === numero)
      if (!trouve) return { authentique: false, raison: 'inconnu', numero }
      return {
        authentique: !!trouve.carte_payee,
        raison: trouve.carte_payee ? null : 'non-validee',
        numero: trouve.numero_carte,
        membre: {
          id: trouve.id,
          prenom: trouve.prenom,
          nom: trouve.nom,
          numero_carte: trouve.numero_carte,
          carte_payee: !!trouve.carte_payee
        }
      }
    }

    if (nom === 'stats') {
      exigerAuth(opts)
      return {
        membres: etat.membres.length,
        chauffeurs: etat.chauffeurs.length,
        caravanes: etat.caravanes.length,
        paiements_en_attente: etat.inscriptions.filter((i) => i.statut === 'inscrit').length
      }
    }


    erreur('Fonction inconnue : ' + nom)
  }
}
