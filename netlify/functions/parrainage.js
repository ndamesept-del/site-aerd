// Parrainage (bureau seulement, jeton du bureau).
//
// Le bureau choisit les parrains et les filleuls, puis enregistre
// les paires ici. Le site ne décide pas qui est ancien ni qui est
// nouveau : il enregistre et affiche juste ce que le bureau a décidé.
//
// GET  /.netlify/functions/parrainage
//   Tous les membres avec leur parrain : id, prénom, nom, téléphone,
//   filière, niveau, parrain_telephone, parrain_prenom, parrain_nom.
//   Triés par nom, limite 500.
//
// POST /.netlify/functions/parrainage
//   { action: 'definir', filleul_id, parrain_telephone }
//     Attribue un parrain à un filleul. On vérifie que le filleul
//     existe et que le numéro du parrain existe dans la table des
//     membres (comparaison sans espaces). On refuse si le parrain
//     est le filleul lui-même.
//   { action: 'retirer', filleul_id }
//     Retire le parrain du filleul (parrain_telephone mis à NULL).
import { getPool, reponse, erreur, pasDeBase, lireCorps, nettoyerTexte } from './db.js'
import { jetonValide, nonAutorise } from './auth.js'

function sansEspaces(telephone) {
  return String(telephone || '').replace(/\s/g, '')
}

export async function handler(event) {
  if (!jetonValide(event)) return nonAutorise()
  const pool = getPool()
  if (!pool) return pasDeBase()

  try {
    if (event.httpMethod === 'GET') {
      const res = await pool.query(
        `SELECT m.id, m.prenom, m.nom, m.telephone, m.ufr_departement, m.niveau, m.parrain_telephone,
                p.prenom AS parrain_prenom, p.nom AS parrain_nom
         FROM membres m
         LEFT JOIN membres p
           ON REPLACE(p.telephone, ' ', '') = REPLACE(m.parrain_telephone, ' ', '')
         ORDER BY m.nom ASC, m.prenom ASC
         LIMIT 500`
      )
      return reponse(200, {
        membres: res.rows.map((m) => ({
          id: m.id,
          prenom: m.prenom,
          nom: m.nom,
          telephone: m.telephone,
          ufr_departement: m.ufr_departement,
          niveau: m.niveau,
          parrain_telephone: m.parrain_telephone || null,
          parrain_prenom: m.parrain_prenom || null,
          parrain_nom: m.parrain_nom || null
        }))
      })
    }

    if (event.httpMethod !== 'POST') return erreur('Méthode non autorisée.', 405)
    const corps = lireCorps(event)
    const filleulId = Number(corps.filleul_id || corps.id)
    if (!filleulId) return erreur('Filleul introuvable.', 400)

    if (corps.action === 'retirer') {
      const res = await pool.query(
        `UPDATE membres SET parrain_telephone = NULL WHERE id = $1
         RETURNING id, prenom, nom, telephone, ufr_departement, niveau, parrain_telephone`,
        [filleulId]
      )
      if (res.rows.length === 0) return erreur('Filleul introuvable.', 404)
      return reponse(200, { membre: res.rows[0] })
    }

    if (corps.action === 'definir') {
      const parrainTelephone = nettoyerTexte(corps.parrain_telephone)
      if (!parrainTelephone) return erreur('Choisis un parrain dans la liste.', 400)
      const filleul = await pool.query('SELECT id, telephone FROM membres WHERE id = $1', [filleulId])
      if (filleul.rows.length === 0) return erreur('Filleul introuvable.', 404)
      // Le parrain doit être un membre de la base (comparaison sans espaces).
      const parrain = await pool.query(
        "SELECT id, prenom, nom, telephone FROM membres WHERE REPLACE(telephone, ' ', '') = $1",
        [sansEspaces(parrainTelephone)]
      )
      if (parrain.rows.length === 0) {
        return erreur('Ce parrain n’est pas dans la liste des membres.', 400)
      }
      if (sansEspaces(parrain.rows[0].telephone) === sansEspaces(filleul.rows[0].telephone)) {
        return erreur('Un membre ne peut pas être son propre parrain.', 400)
      }
      const res = await pool.query(
        `UPDATE membres SET parrain_telephone = $2 WHERE id = $1
         RETURNING id, prenom, nom, telephone, ufr_departement, niveau, parrain_telephone`,
        [filleulId, parrain.rows[0].telephone]
      )
      return reponse(200, {
        membre: res.rows[0],
        parrain: {
          prenom: parrain.rows[0].prenom,
          nom: parrain.rows[0].nom,
          telephone: parrain.rows[0].telephone
        }
      })
    }

    return erreur('Action inconnue.', 400)
  } catch (e) {
    console.error(e)
    return erreur('Une erreur est survenue.')
  }
}
