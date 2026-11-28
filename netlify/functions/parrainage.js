// Parrainage (bureau seulement, jeton du bureau).
//
// Règle décidée par Ndame : les filleuls sont les nouveaux en L1,
// les parrains sont les membres en L2, L3, M1 ou M2. Seuls les L1
// peuvent avoir un parrain. Le bureau choisit les paires parmi ces
// deux groupes, puis les enregistre ici. Le site ne choisit pas qui
// est parrain de qui : il enregistre et affiche juste ce que le
// bureau a décidé, et il refuse un parrain en L1 comme un filleul
// qui n'est pas en L1.
//
// GET  /.netlify/functions/parrainage
//   Tous les membres avec leur parrain : id, prénom, nom, téléphone,
//   filière, niveau, parrain_telephone, parrain_prenom, parrain_nom.
//   Triés par nom, limite 500.
//
// POST /.netlify/functions/parrainage
//   { action: 'definir', filleul_id, parrain_telephone }
//     Attribue un parrain à un filleul. On vérifie que le filleul
//     existe et qu'il est en L1 (seuls les L1 peuvent avoir un
//     parrain), et que le numéro du parrain existe dans la table
//     des membres (comparaison sans espaces) et que le parrain est
//     en L2, L3, M1 ou M2. On refuse si le parrain est le filleul
//     lui-même.
//   { action: 'retirer', filleul_id }
//     Retire le parrain du filleul (parrain_telephone mis à NULL).
//   { action: 'generer', paires: [{ filleul_id, parrain_telephone }, ...] }
//     Enregistre d'un coup les paires du tirage au sort (loterie
//     équilibrée). On vérifie chaque paire comme pour 'definir'
//     (filleul en L1, parrain en L2, L3, M1 ou M2, pas
//     d'auto-parrainage), puis on enregistre tout dans une
//     transaction : soit tout est enregistré, soit rien.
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
      const filleul = await pool.query('SELECT id, telephone, niveau FROM membres WHERE id = $1', [filleulId])
      if (filleul.rows.length === 0) return erreur('Filleul introuvable.', 404)
      // Le parrain doit être un membre de la base (comparaison sans espaces),
      // et en L2, L3, M1 ou M2 : les L1 sont des filleuls, pas des parrains.
      const parrain = await pool.query(
        "SELECT id, prenom, nom, telephone, niveau FROM membres WHERE REPLACE(telephone, ' ', '') = $1",
        [sansEspaces(parrainTelephone)]
      )
      if (parrain.rows.length === 0) {
        return erreur('Ce parrain n’est pas dans la liste des membres.', 400)
      }
      if (!['L2', 'L3', 'M1', 'M2'].includes(parrain.rows[0].niveau)) {
        return erreur('Le parrain doit être en L2, L3, M1 ou M2.', 400)
      }
      if (sansEspaces(parrain.rows[0].telephone) === sansEspaces(filleul.rows[0].telephone)) {
        return erreur('Un membre ne peut pas être son propre parrain.', 400)
      }
      // Seuls les membres en L1 peuvent avoir un parrain.
      if (filleul.rows[0].niveau !== 'L1') {
        return erreur('Seuls les membres en L1 peuvent avoir un parrain.', 400)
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

    if (corps.action === 'generer') {
      const paires = corps.paires
      if (!Array.isArray(paires) || paires.length === 0) {
        return erreur('Aucune paire à enregistrer.', 400)
      }
      // On vérifie toutes les paires, puis on enregistre tout d'un
      // coup dans une transaction : soit tout est enregistré, soit rien.
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const enregistrees = []
        for (const paire of paires) {
          const filleulId = Number(paire.filleul_id || paire.id)
          const parrainTelephone = nettoyerTexte(paire.parrain_telephone)
          if (!filleulId || !parrainTelephone) throw new Error('Paire incomplète.')
          const filleul = await client.query(
            'SELECT id, prenom, nom, telephone, niveau FROM membres WHERE id = $1',
            [filleulId]
          )
          if (filleul.rows.length === 0) throw new Error('Filleul introuvable.')
          const parrain = await client.query(
            "SELECT id, prenom, nom, telephone, niveau FROM membres WHERE REPLACE(telephone, ' ', '') = $1",
            [sansEspaces(parrainTelephone)]
          )
          if (parrain.rows.length === 0) {
            throw new Error('Ce parrain n’est pas dans la liste des membres.')
          }
          if (sansEspaces(parrain.rows[0].telephone) === sansEspaces(filleul.rows[0].telephone)) {
            throw new Error('Un membre ne peut pas être son propre parrain.')
          }
          // Seuls les membres en L1 peuvent avoir un parrain.
          if (filleul.rows[0].niveau !== 'L1') {
            throw new Error('Seuls les membres en L1 peuvent avoir un parrain.')
          }
          if (!['L2', 'L3', 'M1', 'M2'].includes(parrain.rows[0].niveau)) {
            throw new Error('Le parrain doit être en L2, L3, M1 ou M2.')
          }
          await client.query('UPDATE membres SET parrain_telephone = $2 WHERE id = $1', [
            filleulId,
            parrain.rows[0].telephone
          ])
          enregistrees.push({
            filleul_id: filleulId,
            filleul_prenom: filleul.rows[0].prenom,
            filleul_nom: filleul.rows[0].nom,
            parrain_prenom: parrain.rows[0].prenom,
            parrain_nom: parrain.rows[0].nom,
            parrain_telephone: parrain.rows[0].telephone
          })
        }
        await client.query('COMMIT')
        return reponse(200, { paires: enregistrees })
      } catch (e) {
        await client.query('ROLLBACK')
        if (/Filleul|parrain|Paire/.test(e.message)) return erreur(e.message, 400)
        throw e
      } finally {
        client.release()
      }
    }

    return erreur('Action inconnue.', 400)
  } catch (e) {
    console.error(e)
    return erreur('Une erreur est survenue.')
  }
}
