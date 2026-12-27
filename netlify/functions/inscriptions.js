// Inscriptions aux caravanes.
//
// POST /.netlify/functions/inscriptions
//   Public, sans jeton :
//     { action: 'inscrire', caravane_id, prenom, nom, telephone }
//     { action: 'desister', caravane_id, telephone }
//   Bureau, avec jeton caravanes :
//     { action: 'marquer-paye', inscription_id }
//     { action: 'remettre-en-attente', inscription_id }
//       (corrige un « payé » marqué par erreur, sans retirer la personne)
//     { action: 'marquer-recu-envoye', inscription_id }
//       (v34 : note la date d'envoi du reçu par WhatsApp, au clic du
//       bouton bureau, pour le badge « ✓ Reçu envoyé » partagé)
//     { action: 'retirer', inscription_id }
import { getPool, reponse, erreur, pasDeBase, lireCorps, nettoyerTexte } from './db.js'
import { jetonCaravanesValide, nonAutoriseCaravanes } from './auth.js'

// Anti-spam simple (en mémoire de la fonction, première ligne de
// défense) : une même personne ne peut pas s'inscrire deux fois
// en moins de 60 secondes, et pas plus de 20 inscriptions par
// minute au total. Les fonctions Netlify sont éphémères, donc
// cette limite ne remplace pas la vérification du doublon en base.
const dernieresParTelephone = new Map()
const dernieresInscriptions = []

function tropRapide(telephone) {
  const maintenant = Date.now()
  const derniere = dernieresParTelephone.get(telephone)
  if (derniere && maintenant - derniere < 60 * 1000) return true
  while (dernieresInscriptions.length > 0 && maintenant - dernieresInscriptions[0] > 60 * 1000) {
    dernieresInscriptions.shift()
  }
  if (dernieresInscriptions.length >= 20) return true
  dernieresParTelephone.set(telephone, maintenant)
  dernieresInscriptions.push(maintenant)
  return false
}

export async function handler(event) {
  if (event.httpMethod !== 'POST') return erreur('Méthode non autorisée.', 405)
  const pool = getPool()
  if (!pool) return pasDeBase()
  const corps = lireCorps(event)

  try {
    if (corps.action === 'inscrire') {
      // Champ piège anti-spam (honeypot) : le formulaire public
      // contient un champ invisible pour une vraie personne.
      // Si un robot le remplit, on refuse l'inscription.
      if (nettoyerTexte(corps.site_web)) {
        return erreur('Une erreur est survenue.', 400)
      }
      const caravane_id = Number(corps.caravane_id)
      const prenom = nettoyerTexte(corps.prenom)
      const nom = nettoyerTexte(corps.nom)
      const telephone = nettoyerTexte(corps.telephone)
      if (!caravane_id || !prenom || !nom || !telephone) {
        return erreur('Prénom, nom et numéro de téléphone sont obligatoires.', 400)
      }
      if (telephone.replace(/\D/g, '').length < 9) {
        return erreur('Le numéro de téléphone semble incomplet.', 400)
      }
      if (tropRapide(telephone)) {
        return erreur('Trop de tentatives rapprochées. Attends une minute avant de réessayer.', 429)
      }
      const car = await pool.query('SELECT id, nombre_places FROM caravanes WHERE id = $1', [caravane_id])
      if (car.rows.length === 0) return erreur('Caravane introuvable.', 404)
      const existante = await pool.query(
        `SELECT id, statut FROM inscriptions
         WHERE caravane_id = $1 AND telephone = $2 AND statut <> 'désisté'`,
        [caravane_id, telephone]
      )
      if (existante.rows.length > 0) {
        return erreur('Ce numéro est déjà inscrit à cette caravane.', 400)
      }
      // Nombre de places (v25) : NULL = illimité. Si la caravane est
      // complète, plus personne ne peut s'inscrire.
      if (car.rows[0].nombre_places != null) {
        const compte = await pool.query(
          `SELECT COUNT(*) AS n FROM inscriptions WHERE caravane_id = $1 AND statut <> 'désisté'`,
          [caravane_id]
        )
        if (Number(compte.rows[0].n) >= Number(car.rows[0].nombre_places)) {
          return erreur('Caravane complète : toutes les places sont prises. Contacte le bureau si tu as un problème.', 400)
        }
      }
      const ancienne = await pool.query(
        `SELECT id FROM inscriptions
         WHERE caravane_id = $1 AND telephone = $2 AND statut = 'désisté'`,
        [caravane_id, telephone]
      )
      if (ancienne.rows.length > 0) {
        const maj = await pool.query(
          `UPDATE inscriptions SET prenom = $1, nom = $2, statut = 'inscrit'
           WHERE id = $3 RETURNING id, prenom, nom, telephone, statut`,
          [prenom, nom, ancienne.rows[0].id]
        )
        return reponse(200, { inscription: maj.rows[0] })
      }
      const ins = await pool.query(
        `INSERT INTO inscriptions (caravane_id, prenom, nom, telephone, statut)
         VALUES ($1, $2, $3, $4, 'inscrit') RETURNING id, prenom, nom, telephone, statut`,
        [caravane_id, prenom, nom, telephone]
      )
      return reponse(201, { inscription: ins.rows[0] })
    }

    if (corps.action === 'desister') {
      const caravane_id = Number(corps.caravane_id)
      const telephone = nettoyerTexte(corps.telephone)
      if (!caravane_id || !telephone) return erreur('Numéro de téléphone obligatoire.', 400)
      // Règle des désistements : fermés quand il reste moins de 24 heures
      // avant le départ, pour ne pas porter préjudice à la caravane.
      const car = await pool.query('SELECT date_depart, heure_depart FROM caravanes WHERE id = $1', [caravane_id])
      if (car.rows.length === 0) return erreur('Caravane introuvable.', 404)
      const ligne = car.rows[0]
      const dateStr = ligne.date_depart instanceof Date
        ? ligne.date_depart.toISOString().slice(0, 10)
        : String(ligne.date_depart).slice(0, 10)
      const heureStr = String(ligne.heure_depart || '08:00').slice(0, 5)
      const depart = new Date(dateStr + 'T' + heureStr + ':00Z')
      if (depart.getTime() - Date.now() < 24 * 3600 * 1000) {
        return erreur('Les désistements sont fermés : la caravane part dans moins de 24 heures. Contacte le bureau.', 400)
      }
      const maj = await pool.query(
        `UPDATE inscriptions SET statut = 'désisté'
         WHERE caravane_id = $1 AND telephone = $2 AND statut <> 'désisté'
         RETURNING id`,
        [caravane_id, telephone]
      )
      if (maj.rows.length === 0) {
        return erreur('Aucune inscription trouvée avec ce numéro pour cette caravane.', 404)
      }
      return reponse(200, { ok: true })
    }

    if (corps.action === 'marquer-recu-envoye') {
      if (!jetonCaravanesValide(event)) return nonAutoriseCaravanes()
      const inscription_id = Number(corps.inscription_id)
      if (!inscription_id) return erreur('Inscription introuvable.', 400)
      try {
        // Seulement pour un payé : on ne marque jamais un envoi pour
        // quelqu'un en attente. Renvoyer met simplement la date à jour.
        // L'historique reste si la personne est remise en attente puis
        // remarquée payée : le badge dit honnêtement le dernier envoi.
        const maj = await pool.query(
          `UPDATE inscriptions SET recu_envoye_le = NOW()
           WHERE id = $1 AND statut = 'payé'
           RETURNING id, recu_envoye_le`,
          [inscription_id]
        )
        if (maj.rows.length === 0) {
          return erreur('Reçu non marqué : cette personne n’est pas marquée payée.', 400)
        }
        return reponse(200, {
          ok: true,
          recu_envoye_le: new Date(maj.rows[0].recu_envoye_le).toISOString()
        })
      } catch (e) {
        // Colonne absente : le SQL recu-envoye n'a pas encore été
        // lancé dans Neon. On ne casse rien, WhatsApp s'est ouvert,
        // on signale juste que le badge n'est pas encore enregistré.
        if (e.code === '42703') {
          return reponse(200, { ok: true, recu_envoye_le: null, sql_manquant: true })
        }
        throw e
      }
    }

    if (corps.action === 'marquer-paye' || corps.action === 'remettre-en-attente' || corps.action === 'retirer') {
      if (!jetonCaravanesValide(event)) return nonAutoriseCaravanes()
      const inscription_id = Number(corps.inscription_id)
      if (!inscription_id) return erreur('Inscription introuvable.', 400)
      const statut =
        corps.action === 'marquer-paye' ? 'payé' :
        corps.action === 'remettre-en-attente' ? 'inscrit' : 'désisté'
      const maj = await pool.query(
        `UPDATE inscriptions SET statut = $1 WHERE id = $2
         RETURNING id, prenom, nom, telephone, statut`,
        [statut, inscription_id]
      )
      if (maj.rows.length === 0) return erreur('Inscription introuvable.', 404)
      return reponse(200, { inscription: maj.rows[0] })
    }

    return erreur('Action inconnue.', 400)
  } catch (e) {
    console.error(e)
    return erreur('Une erreur est survenue.')
  }
}
