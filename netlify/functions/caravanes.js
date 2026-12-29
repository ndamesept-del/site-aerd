// Caravanes.
//
// GET  /.netlify/functions/caravanes
//   Public : les caravanes à venir, avec chauffeur, compteurs d'inscrits
//   et de payés, et la liste publique des inscrits (prénom, nom et statut
//   seulement — JAMAIS de numéro de téléphone, les numéros restent privés).
//   Avec ?details=1 et le jeton caravanes : toutes les caravanes, avec la liste des inscriptions.
// POST /.netlify/functions/caravanes  (jeton caravanes)
//   Créer une caravane : { date_depart, destination, lieu_depart?,
//   numero_wave_responsable, montant_fcfa?, nombre_places? (null = illimité), chauffeur_id? ,
//   nouveau_chauffeur? { prenom, nom, telephone } }
import { getPool, reponse, erreur, pasDeBase, lireCorps, nettoyerTexte } from './db.js'
import { jetonCaravanesValide, nonAutoriseCaravanes, creerCodeRecu } from './auth.js'

// Lieu de départ par défaut, selon la destination (même règle que
// lieuDepartParDefaut dans src/data.js, recopiée ici car les fonctions
// Netlify ne partagent pas le code de src).
function lieuDepartParDefaut(destination) {
  const d = String(destination || '').toLowerCase()
  if (d.includes('dakar') || d.includes('diamniadio')) return 'Gouvernance de Diourbel'
  if (d.includes('diourbel') || d.includes('bambey')) return 'UAM, Diamniadio'
  return ''
}

// La base renvoie les dates comme des objets Date (sérialisés ensuite en
// « 2026-11-29T00:00:00.000Z ») et les heures en « 08:00:00 » : on renvoie
// des textes simples (« 2026-11-29 », « 08:00 ») pour que l'affichage
// reste « samedi 29 novembre 2026 » et « 08:00 » partout.
function normaliserDate(valeur) {
  if (valeur instanceof Date) return valeur.toISOString().slice(0, 10)
  return String(valeur || '').slice(0, 10)
}

function avecChauffeur(ligne) {
  return {
    id: ligne.id,
    date_depart: normaliserDate(ligne.date_depart),
    heure_depart: String(ligne.heure_depart || '08:00').slice(0, 5),
    destination: ligne.destination,
    lieu_depart: ligne.lieu_depart || null,
    numero_wave_responsable: ligne.numero_wave_responsable,
    montant_fcfa: ligne.montant_fcfa == null ? null : Number(ligne.montant_fcfa),
    // Réduction carte : propre à chaque caravane (0/null = pas de réduction).
    reduction_carte: ligne.reduction_carte == null ? 0 : Number(ligne.reduction_carte),
    nombre_places: ligne.nombre_places == null ? null : Number(ligne.nombre_places),
    exemple: !!ligne.exemple,
    chauffeur: ligne.chauffeur_id
      ? { prenom: ligne.ch_prenom, nom: ligne.ch_nom, telephone: ligne.ch_telephone }
      : null
  }
}

export async function handler(event) {
  const pool = getPool()
  if (!pool) return pasDeBase()

  if (event.httpMethod === 'GET') {
    const details = event.queryStringParameters?.details === '1'
    if (details && !jetonCaravanesValide(event)) return nonAutoriseCaravanes()
    try {
      if (details) {
        const res = await pool.query(
          `SELECT c.*, ch.prenom AS ch_prenom, ch.nom AS ch_nom, ch.telephone AS ch_telephone
           FROM caravanes c LEFT JOIN chauffeurs ch ON ch.id = c.chauffeur_id
           ORDER BY c.date_depart DESC`
        )
        const caravanes = []
        for (const ligne of res.rows) {
          // a_carte_payee : lecture seule, pour le badge « ★ Carte » du bureau
          // (réduction de 500 FCFA). Jointure sur les 9 derniers chiffres du
          // téléphone, comme la normalisation du formulaire d'inscription
          // (inscription-formulaire.js) : les membres y sont stockés en 9
          // chiffres, les inscriptions caravane peuvent contenir espaces ou
          // indicatif +221. Aucun changement de schéma.
          // recu_envoye_le (v34) : date du dernier envoi du reçu par
          // WhatsApp, pour le badge « ✓ Reçu envoyé » du bureau.
          // Tolérance : si le SQL recu-envoye n'a pas encore été lancé
          // dans Neon, la colonne n'existe pas (erreur 42703) et on
          // relit sans elle, avec recu_envoye_le = null. Le site
          // marche comme avant, le badge apparaîtra après le SQL.
          const requeteInscriptions = (avecRecuEnvoye) => pool.query(
            `SELECT i.id, i.prenom, i.nom, i.telephone, i.statut, i.exemple,
                    ${avecRecuEnvoye ? 'i.recu_envoye_le,' : 'NULL AS recu_envoye_le,'}
                    EXISTS (
                      SELECT 1 FROM membres m
                      WHERE m.carte_payee = TRUE
                        AND RIGHT(regexp_replace(m.telephone, '\\D', '', 'g'), 9)
                          = RIGHT(regexp_replace(i.telephone, '\\D', '', 'g'), 9)
                        AND LENGTH(regexp_replace(i.telephone, '\\D', '', 'g')) >= 9
                    ) AS a_carte_payee
             FROM inscriptions i WHERE i.caravane_id = $1 ORDER BY i.created_at ASC`,
            [ligne.id]
          )
          let ins
          try {
            ins = await requeteInscriptions(true)
          } catch (e) {
            if (e.code !== '42703') throw e
            ins = await requeteInscriptions(false)
          }
          const caravane = avecChauffeur(ligne)
          caravanes.push({
            ...caravane,
            // code_recu : seulement pour les payés, seulement dans la
            // réponse bureau protégée par le jeton caravanes. Il sert
            // au bouton « Envoyer le reçu par WhatsApp » : le lien
            // /mon-recu?code=... ouvre le reçu de cette personne.
            inscriptions: ins.rows.map((i) => ({
              ...i,
              recu_envoye_le: i.recu_envoye_le
                ? new Date(i.recu_envoye_le).toISOString()
                : null,
              a_carte_payee: !!i.a_carte_payee,
              code_recu: i.statut === 'payé' ? creerCodeRecu({ ...i, caravane_id: ligne.id }) : null
            })),
            inscrits: ins.rows.filter((i) => i.statut !== 'désisté').length,
            places_restantes: caravane.nombre_places == null ? null : Math.max(0, caravane.nombre_places - ins.rows.filter((i) => i.statut !== 'désisté').length)
          })
        }
        return reponse(200, { caravanes })
      }
      const res = await pool.query(
        `SELECT c.*, ch.prenom AS ch_prenom, ch.nom AS ch_nom, ch.telephone AS ch_telephone,
                COUNT(i.id) FILTER (WHERE i.statut <> 'désisté') AS inscrits,
                COUNT(i.id) FILTER (WHERE i.statut = 'payé') AS payes
         FROM caravanes c
         LEFT JOIN chauffeurs ch ON ch.id = c.chauffeur_id
         LEFT JOIN inscriptions i ON i.caravane_id = c.id
         WHERE c.date_depart >= CURRENT_DATE
         GROUP BY c.id, ch.prenom, ch.nom, ch.telephone
         ORDER BY c.date_depart ASC`
      )
      // Liste publique des inscrits : prénom, nom et statut seulement.
      // Les numéros de téléphone ne sortent jamais de la base ici.
      const listes = await pool.query(
        `SELECT caravane_id, prenom, nom, statut FROM inscriptions
         WHERE caravane_id = ANY($1) AND statut <> 'désisté'
         ORDER BY created_at ASC`,
        [res.rows.map((r) => r.id)]
      )
      const parCaravane = {}
      for (const ligne of listes.rows) {
        if (!parCaravane[ligne.caravane_id]) parCaravane[ligne.caravane_id] = []
        parCaravane[ligne.caravane_id].push({ prenom: ligne.prenom, nom: ligne.nom, statut: ligne.statut })
      }
      return reponse(200, {
        caravanes: res.rows.map((ligne) => ({
          ...avecChauffeur(ligne),
          inscrits: Number(ligne.inscrits),
          payes: Number(ligne.payes),
          places_restantes: ligne.nombre_places == null ? null : Math.max(0, Number(ligne.nombre_places) - Number(ligne.inscrits)),
          inscrits_liste: parCaravane[ligne.id] || []
        }))
      })
    } catch (e) {
      console.error(e)
      return erreur('Impossible de charger les caravanes.')
    }
  }

  if (event.httpMethod === 'POST') {
    const corps = lireCorps(event)
    if (!jetonCaravanesValide(event)) return nonAutoriseCaravanes()
    const date_depart = nettoyerTexte(corps.date_depart)
    const heure_depart = /^\d{2}:\d{2}$/.test(String(corps.heure_depart || '')) ? corps.heure_depart : '08:00'
    const destination = nettoyerTexte(corps.destination)
    const lieu_depart = nettoyerTexte(corps.lieu_depart) || lieuDepartParDefaut(destination)
    const numero_wave = nettoyerTexte(corps.numero_wave_responsable)
    const montant_fcfa =
      corps.montant_fcfa === '' || corps.montant_fcfa == null
        ? null
        : Math.trunc(Number(corps.montant_fcfa))
    if (!date_depart || !destination || !numero_wave) {
      return erreur('Date, destination et numéro Wave sont obligatoires.', 400)
    }
    if (montant_fcfa != null && (!Number.isFinite(montant_fcfa) || montant_fcfa < 0)) {
      return erreur('Le montant doit être un nombre positif, en FCFA.', 400)
    }
    const reduction_carte =
      corps.reduction_carte === '' || corps.reduction_carte == null
        ? 0
        : Math.trunc(Number(corps.reduction_carte))
    if (!Number.isFinite(reduction_carte) || reduction_carte < 0) {
      return erreur('La réduction carte doit être un nombre positif, en FCFA, ou 0 pour aucune réduction.', 400)
    }
    const nombre_places =
      corps.nombre_places === '' || corps.nombre_places == null
        ? null
        : Math.trunc(Number(corps.nombre_places))
    if (nombre_places != null && (!Number.isFinite(nombre_places) || nombre_places < 1)) {
      return erreur('Le nombre de places doit être un nombre entier positif, ou vide pour illimité.', 400)
    }
    try {
      let chauffeur_id = corps.chauffeur_id ? Number(corps.chauffeur_id) : null
      if (corps.nouveau_chauffeur && nettoyerTexte(corps.nouveau_chauffeur.nom)) {
        const nc = corps.nouveau_chauffeur
        if (!nettoyerTexte(nc.prenom) || !nettoyerTexte(nc.telephone)) {
          return erreur('Prénom et numéro du nouveau chauffeur sont obligatoires.', 400)
        }
        const ins = await pool.query(
          'INSERT INTO chauffeurs (prenom, nom, telephone) VALUES ($1, $2, $3) RETURNING id',
          [nettoyerTexte(nc.prenom), nettoyerTexte(nc.nom), nettoyerTexte(nc.telephone)]
        )
        chauffeur_id = ins.rows[0].id
      }
      const res = await pool.query(
        `INSERT INTO caravanes (date_depart, heure_depart, destination, lieu_depart, chauffeur_id, numero_wave_responsable, montant_fcfa, nombre_places, reduction_carte)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [date_depart, heure_depart, destination, lieu_depart || null, chauffeur_id, numero_wave, montant_fcfa, nombre_places, reduction_carte]
      )
      return reponse(201, { caravane_id: res.rows[0].id })
    } catch (e) {
      console.error(e)
      return erreur('Impossible de créer cette caravane.')
    }
  }

  // Modifier une caravane existante : réduction carte et/ou nombre de
  // places (v35). On ne touche qu'aux champs présents dans le corps,
  // pour que changer les places n'écrase pas la réduction, et
  // inversement. Le nombre de places peut être mis SOUS le nombre
  // d'inscrits actuels (ex : bus de 57 places, 58 déjà inscrits) :
  // les inscriptions se ferment tout de suite, mais personne n'est
  // supprimé automatiquement, le bureau gère les personnes en trop.
  // nombre_places vide ou null = illimité.
  if (event.httpMethod === 'PUT') {
    if (!jetonCaravanesValide(event)) return nonAutoriseCaravanes()
    const corps = lireCorps(event)
    const id = Number(corps.id)
    if (!id) return erreur('Caravane introuvable.', 400)
    const champs = []
    const valeurs = [id]
    const retour = { ok: true }
    if ('reduction_carte' in corps) {
      const reduction_carte =
        corps.reduction_carte === '' || corps.reduction_carte == null
          ? 0
          : Math.trunc(Number(corps.reduction_carte))
      if (!Number.isFinite(reduction_carte) || reduction_carte < 0) {
        return erreur('La réduction carte doit être un nombre positif, en FCFA, ou 0 pour aucune réduction.', 400)
      }
      valeurs.push(reduction_carte)
      champs.push('reduction_carte = $' + valeurs.length)
      retour.reduction_carte = reduction_carte
    }
    if ('nombre_places' in corps) {
      const nombre_places =
        corps.nombre_places === '' || corps.nombre_places == null
          ? null
          : Math.trunc(Number(corps.nombre_places))
      if (nombre_places != null && (!Number.isFinite(nombre_places) || nombre_places < 1)) {
        return erreur('Le nombre de places doit être un nombre entier positif, ou vide pour illimité.', 400)
      }
      valeurs.push(nombre_places)
      champs.push('nombre_places = $' + valeurs.length)
      retour.nombre_places = nombre_places
    }
    if (champs.length === 0) return erreur('Rien à modifier.', 400)
    try {
      const res = await pool.query(
        'UPDATE caravanes SET ' + champs.join(', ') + ' WHERE id = $1 RETURNING id',
        valeurs
      )
      if (res.rows.length === 0) return erreur('Caravane introuvable.', 404)
      return reponse(200, retour)
    } catch (e) {
      console.error(e)
      return erreur('Impossible de modifier cette caravane.')
    }
  }

  if (event.httpMethod === 'DELETE') {
    if (!jetonCaravanesValide(event)) return nonAutoriseCaravanes()
    const corps = lireCorps(event)
    const id = Number(corps.id)
    if (!id) return erreur('Caravane introuvable.', 400)
    try {
      // Les inscriptions liées sont supprimées automatiquement
      // (ON DELETE CASCADE dans le schéma).
      const res = await pool.query('DELETE FROM caravanes WHERE id = $1 RETURNING id', [id])
      if (res.rows.length === 0) return erreur('Caravane introuvable.', 404)
      return reponse(200, { ok: true })
    } catch (e) {
      console.error(e)
      return erreur('Impossible de supprimer cette caravane.')
    }
  }

  return erreur('Méthode non autorisée.', 405)
}
