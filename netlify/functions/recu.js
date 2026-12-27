// Reçu de paiement caravane, ouvert depuis le lien WhatsApp envoyé
// par le bureau.
//
// GET /.netlify/functions/recu?code=...
//   Public, sans compte : le lien contient un code opaque signé côté
//   serveur (voir creerCodeRecu dans auth.js). On ne renvoie le reçu
//   que si le code correspond à une inscription toujours marquée
//   « payé ». Code faux, personne non payée, remise en attente ou
//   retirée : même réponse générique, aucune donnée personnelle.
//   Le téléphone n'est renvoyé que masqué.
import { getPool, reponse, erreur, pasDeBase } from './db.js'
import { codeRecuValide } from './auth.js'

function lieuDepartParDefaut(destination) {
  const d = String(destination || '').toLowerCase()
  if (d.includes('dakar') || d.includes('diamniadio')) return 'Gouvernance de Diourbel'
  if (d.includes('diourbel') || d.includes('bambey')) return 'UAM, Diamniadio'
  return ''
}

function telephoneMasque(telephone) {
  const tel9 = String(telephone || '').replace(/\D/g, '').slice(-9)
  return tel9.length >= 9 ? tel9.slice(0, 2) + ' *** ** ' + tel9.slice(-2) : '—'
}

// Anti-abus simple, en mémoire de la fonction : pas plus de 60
// ouvertures par minute et par adresse, pour freiner les essais de
// codes au hasard. Le code fait 40 caractères hexadécimaux signés :
// le deviner reste de toute façon hors de portée.
const ouverturesParAdresse = new Map()
function tropRapide(adresse) {
  const maintenant = Date.now()
  const liste = (ouverturesParAdresse.get(adresse) || []).filter((t) => maintenant - t < 60 * 1000)
  liste.push(maintenant)
  ouverturesParAdresse.set(adresse, liste)
  return liste.length > 60
}

export async function handler(event) {
  if (event.httpMethod !== 'GET') return erreur('Méthode non autorisée.', 405)
  const pool = getPool()
  if (!pool) return pasDeBase()

  const code = String(event.queryStringParameters?.code || '').trim().toLowerCase()
  if (!/^[a-f0-9]{40}$/.test(code)) {
    return erreur('Reçu introuvable. Vérifie le lien reçu par WhatsApp, ou contacte le bureau.', 404)
  }
  const adresse =
    event.headers?.['x-nf-client-connection-ip'] ||
    event.headers?.['x-forwarded-for'] ||
    'inconnue'
  if (tropRapide(adresse)) {
    return erreur('Trop de tentatives rapprochées. Attends une minute avant de réessayer.', 429)
  }

  try {
    // On ne cherche que parmi les inscriptions marquées « payé » :
    // un lien envoyé puis annulé par « Remettre en attente » ne
    // donne plus accès au reçu. Le nombre d'inscrits payés d'une
    // amicale reste petit, la comparaison code par code est rapide.
    const res = await pool.query(
      `SELECT i.id, i.caravane_id, i.prenom, i.nom, i.telephone,
              c.destination, c.date_depart, c.heure_depart, c.lieu_depart,
              c.montant_fcfa, c.reduction_carte,
              EXISTS (
                SELECT 1 FROM membres m
                WHERE m.carte_payee = TRUE
                  AND RIGHT(regexp_replace(m.telephone, '\\D', '', 'g'), 9)
                    = RIGHT(regexp_replace(i.telephone, '\\D', '', 'g'), 9)
                  AND LENGTH(regexp_replace(i.telephone, '\\D', '', 'g')) >= 9
              ) AS a_carte_payee
       FROM inscriptions i
       JOIN caravanes c ON c.id = i.caravane_id
       WHERE i.statut = 'payé'`
    )
    const ligne = res.rows.find((r) => codeRecuValide(code, r))
    if (!ligne) {
      return erreur('Reçu introuvable. Vérifie le lien reçu par WhatsApp, ou contacte le bureau.', 404)
    }
    const montant = ligne.montant_fcfa == null ? null : Number(ligne.montant_fcfa)
    const reductionBrute = ligne.reduction_carte == null ? 0 : Number(ligne.reduction_carte)
    const reduction =
      ligne.a_carte_payee && montant != null && reductionBrute > 0 && montant > reductionBrute
        ? reductionBrute
        : 0
    return reponse(200, {
      recu: {
        prenom: ligne.prenom,
        nom: ligne.nom,
        destination: ligne.destination,
        date_depart:
          ligne.date_depart instanceof Date
            ? ligne.date_depart.toISOString().slice(0, 10)
            : String(ligne.date_depart || '').slice(0, 10),
        heure_depart: String(ligne.heure_depart || '08:00').slice(0, 5),
        lieu_depart: ligne.lieu_depart || lieuDepartParDefaut(ligne.destination),
        montant_paye: montant == null ? null : montant - reduction,
        reduction_carte: reduction,
        telephone_masque: telephoneMasque(ligne.telephone)
      }
    })
  } catch (e) {
    console.error(e)
    return erreur('Impossible de charger ce reçu pour le moment. Réessaie dans quelques minutes.')
  }
}
