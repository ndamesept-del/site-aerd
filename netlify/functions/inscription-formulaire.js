// Inscription automatique depuis le formulaire Google Forms AERD.
//
// POST /.netlify/functions/inscription-formulaire
// En-tête obligatoire : x-formulaire-secret = valeur de la variable
// d'environnement Netlify FORMULAIRE_SECRET (même valeur dans le script
// Google Apps Script du formulaire). Sans elle, refus 401.
// Corps JSON : { prenom, nom, telephone, telephone_parent?,
//                ufr_departement, niveau, origine, boursier? }
// Téléphone normalisé : 9 derniers chiffres. Insertion sans doublon,
// comme les imports SQL manuels. Réponse JSON claire.
import { getPool, reponse, erreur, pasDeBase, lireCorps, nettoyerTexte } from './db.js'

function normaliserTelephone(v) {
  const chiffres = String(v || '').replace(/\D/g, '')
  return chiffres.length >= 9 ? chiffres.slice(-9) : chiffres
}

export async function handler(event) {
  if (event.httpMethod !== 'POST') return erreur('Méthode non autorisée.', 405)

  const secret = process.env.FORMULAIRE_SECRET
  if (!secret) return erreur('FORMULAIRE_SECRET non configurée dans Netlify.', 500)
  const recu = event.headers['x-formulaire-secret'] || event.headers['X-Formulaire-Secret']
  if (recu !== secret) return erreur('Secret invalide.', 401)

  const pool = getPool()
  if (!pool) return pasDeBase()

  const corps = lireCorps(event)
  const prenom = nettoyerTexte(corps.prenom)
  const nom = nettoyerTexte(corps.nom)
  const telephone = normaliserTelephone(corps.telephone)
  const telephoneParentBrut = nettoyerTexte(corps.telephone_parent)
  const telephone_parent = telephoneParentBrut ? normaliserTelephone(telephoneParentBrut) || telephoneParentBrut : null
  const ufr_departement = nettoyerTexte(corps.ufr_departement)
  const niveau = nettoyerTexte(corps.niveau)
  const origine = nettoyerTexte(corps.origine)
  const sexe = ['Masculin', 'Féminin'].includes(nettoyerTexte(corps.sexe)) ? nettoyerTexte(corps.sexe) : null
  const boursier =
    corps.boursier === true || corps.boursier === 'true' || corps.boursier === 'Oui'
      ? true
      : corps.boursier === false || corps.boursier === 'false' || corps.boursier === 'Non'
        ? false
        : null

  if (!prenom || !nom || telephone.length !== 9 || !ufr_departement || !niveau || !origine) {
    return erreur('Champs obligatoires manquants ou téléphone invalide.', 400)
  }
  if (!['L1', 'L2', 'L3', 'M1', 'M2'].includes(niveau)) return erreur('Niveau invalide.', 400)
  if (!['Diourbel', 'Bambey'].includes(origine)) return erreur('Origine invalide.', 400)

  try {
    const res = await pool.query(
      `INSERT INTO membres (prenom, nom, telephone, telephone_parent, ufr_departement, niveau, origine, boursier, sexe)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9
       WHERE NOT EXISTS (SELECT 1 FROM membres WHERE telephone = $3)
       RETURNING id`,
      [prenom, nom, telephone, telephone_parent, ufr_departement, niveau, origine, boursier, sexe]
    )
    if (res.rows.length > 0) return reponse(200, { statut: 'ajoute', id: res.rows[0].id })
    return reponse(200, { statut: 'deja_present' })
  } catch (e) {
    return erreur('Erreur base de données : ' + e.message, 500)
  }
}
