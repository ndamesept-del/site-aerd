// Mon parrain (public, sans jeton).
//
// Le filleul tape son prénom et son nom, comme sur la page
// « Ma carte de membre », et le site lui donne son parrain : nom et
// numéro de téléphone, pour pouvoir le contacter. Le parrainage est
// décidé par le bureau avant : le site ne décide rien, il affiche
// juste ce qui est dans la base (colonne parrain_telephone).
//
// POST /.netlify/functions/mon-parrain  { prenom, nom }
//   Recherche par nom. Renvoie { membres: [...] } : prénom, nom,
//   filière et niveau du filleul, et son parrain (prénom, nom,
//   téléphone) ou parrain null si aucun parrain n'est attribué.
//   Ni le numéro de téléphone du filleul, ni le numéro du parent,
//   ni le statut boursier ne sortent. Le numéro du parrain ne sort
//   que dans cette recherche personnelle (il faut taper son nom),
//   jamais dans une liste publique.
import { getPool, reponse, erreur, pasDeBase, lireCorps, nettoyerTexte } from './db.js'

export async function handler(event) {
  const pool = getPool()
  if (!pool) return pasDeBase()
  if (event.httpMethod !== 'POST') return erreur('Méthode non autorisée.', 405)

  try {
    const corps = lireCorps(event)
    const prenom = nettoyerTexte(corps.prenom)
    const nom = nettoyerTexte(corps.nom)
    if (prenom.length < 2 || nom.length < 2) {
      return erreur('Écris ton prénom et ton nom en entier.', 400)
    }
    // Le parrain est retrouvé par son numéro de téléphone (sans les
    // espaces, car les numéros sont parfois écrits avec des espaces).
    const res = await pool.query(
      `SELECT m.id, m.prenom, m.nom, m.ufr_departement, m.niveau,
              p.prenom AS parrain_prenom, p.nom AS parrain_nom, p.telephone AS parrain_telephone, p.sexe AS parrain_sexe
       FROM membres m
       LEFT JOIN membres p
         ON REPLACE(p.telephone, ' ', '') = REPLACE(m.parrain_telephone, ' ', '')
       WHERE m.prenom ILIKE $1 AND m.nom ILIKE $2
       ORDER BY m.prenom ASC, m.nom ASC
       LIMIT 10`,
      ['%' + prenom + '%', '%' + nom + '%']
    )
    return reponse(200, {
      membres: res.rows.map((m) => ({
        id: m.id,
        prenom: m.prenom,
        nom: m.nom,
        ufr_departement: m.ufr_departement,
        niveau: m.niveau,
        parrain:
          m.parrain_prenom && m.parrain_nom
            ? { prenom: m.parrain_prenom, nom: m.parrain_nom, telephone: m.parrain_telephone, sexe: m.parrain_sexe }
            : null
      }))
    })
  } catch (e) {
    console.error(e)
    return erreur('Une erreur est survenue.')
  }
}
