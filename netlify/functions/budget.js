// Budget de l'amicale, président et trésorier (jeton budget).
// Entrées automatiques : cotisations payées et cartes payées seulement.
// L'argent des caravanes n'est PAS l'argent de l'amicale : le prix est
// fixé en fonction du chauffeur et sert à le payer. Il est donc hors
// budget, jamais additionné au solde ; le détail par caravane (prix réel,
// réduction carte déduite si la caravane l'active et si l'inscrit a une
// carte payée, même logique que le badge bureau) informe seulement le
// bureau pour payer le chauffeur. Si l'amicale gagne un jour quelque
// chose sur une caravane, le bureau l'ajoute en entrée manuelle explicite.
// Lignes manuelles (table depenses, colonne type) : entrées hors site,
// sorties, ajustements explicites. Modifiables et supprimables, pour
// rectifier une valeur et coller à la réalité de la caisse. Un ajustement
// est une ligne visible, jamais un total modifié en cachette.
import { getPool, reponse, erreur, pasDeBase, lireCorps, nettoyerTexte } from './db.js'
import { jetonBudgetValide, nonAutoriseBudget } from './auth.js'

const PRIX_CARTE_FCFA = 1000
const CATEGORIES = ['Carburant', 'Chauffeur', 'Aide sociale', 'Impression', 'Événement', 'Don', 'Subvention', 'Ajustement', 'Correction', 'Autre']
const TYPES = ['entree', 'sortie']

function valider(corps) {
  const date = nettoyerTexte(corps.date)
  const libelle = nettoyerTexte(corps.libelle)
  const montant = Number(corps.montant_fcfa)
  let categorie = nettoyerTexte(corps.categorie) || 'Autre'
  if (!CATEGORIES.includes(categorie)) categorie = 'Autre'
  const type = TYPES.includes(corps.type) ? corps.type : 'sortie'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { erreur: 'Date invalide. Utilise le format AAAA-MM-JJ.' }
  if (!libelle || libelle.length > 120) return { erreur: 'Le motif est obligatoire (120 caractères au maximum).' }
  if (!Number.isInteger(montant) || montant <= 0) return { erreur: 'Le montant doit être un nombre entier supérieur à 0.' }
  return { date, libelle, montant, categorie, type }
}

function ligne(d) {
  return { id: d.id, date: String(d.date_depense).slice(0, 10), libelle: d.libelle, categorie: d.categorie, type: d.type || 'sortie', montant_fcfa: Number(d.montant_fcfa) }
}

export async function handler(event) {
  const pool = getPool()
  if (!pool) return pasDeBase()
  if (!jetonBudgetValide(event)) return nonAutoriseBudget()
  try {
    if (event.httpMethod === 'GET') {
      const cotisations = await pool.query(
        `SELECT COALESCE(SUM(montant_fcfa),0)::int AS total, COUNT(*)::int AS n FROM cotisations WHERE statut='paye'`)
      const cartes = await pool.query(
        `SELECT COUNT(*)::int AS n FROM membres WHERE carte_payee=TRUE`)
      // Par caravane : attendu (inscrits actifs), collecté (payés), reste.
      // Prix réel par inscrit : montant moins réduction si caravane avec
      // réduction ET carte payée (téléphone, 9 derniers chiffres).
      const caravanes = await pool.query(
        `SELECT c.id, c.destination, c.date_depart, c.montant_fcfa,
                COALESCE(c.reduction_carte,0)::int AS reduction_carte,
                COUNT(i.id) FILTER (WHERE i.statut IN ('inscrit','payé'))::int AS inscrits,
                COUNT(i.id) FILTER (WHERE i.statut='payé')::int AS payes,
                COALESCE(SUM(CASE WHEN i.statut IN ('inscrit','payé')
                  THEN GREATEST(COALESCE(c.montant_fcfa,0) - CASE WHEN COALESCE(c.reduction_carte,0)>0 AND EXISTS (
                    SELECT 1 FROM membres m WHERE m.carte_payee=TRUE
                      AND RIGHT(regexp_replace(m.telephone,'\\D','','g'),9)=RIGHT(regexp_replace(i.telephone,'\\D','','g'),9)
                      AND LENGTH(regexp_replace(i.telephone,'\\D','','g'))>=9)
                    THEN LEAST(c.reduction_carte, COALESCE(c.montant_fcfa,0)) ELSE 0 END, 0) ELSE 0 END),0)::int AS attendu,
                COALESCE(SUM(CASE WHEN i.statut='payé'
                  THEN GREATEST(COALESCE(c.montant_fcfa,0) - CASE WHEN COALESCE(c.reduction_carte,0)>0 AND EXISTS (
                    SELECT 1 FROM membres m WHERE m.carte_payee=TRUE
                      AND RIGHT(regexp_replace(m.telephone,'\\D','','g'),9)=RIGHT(regexp_replace(i.telephone,'\\D','','g'),9)
                      AND LENGTH(regexp_replace(i.telephone,'\\D','','g'))>=9)
                    THEN LEAST(c.reduction_carte, COALESCE(c.montant_fcfa,0)) ELSE 0 END, 0) ELSE 0 END),0)::int AS collecte,
                COALESCE(SUM(CASE WHEN i.statut='payé' AND COALESCE(c.reduction_carte,0)>0 AND EXISTS (
                    SELECT 1 FROM membres m WHERE m.carte_payee=TRUE
                      AND RIGHT(regexp_replace(m.telephone,'\\D','','g'),9)=RIGHT(regexp_replace(i.telephone,'\\D','','g'),9)
                      AND LENGTH(regexp_replace(i.telephone,'\\D','','g'))>=9)
                  THEN LEAST(c.reduction_carte, COALESCE(c.montant_fcfa,0)) ELSE 0 END),0)::int AS reductions
         FROM caravanes c LEFT JOIN inscriptions i ON i.caravane_id=c.id
         GROUP BY c.id ORDER BY c.date_depart DESC`)
      const lignes = await pool.query(
        `SELECT id, date_depense, libelle, categorie, montant_fcfa, COALESCE(type,'sortie') AS type
         FROM depenses ORDER BY date_depense DESC, id DESC`)
      const manuelles = lignes.rows.map(ligne)
      const entreesManuelles = manuelles.filter((d) => d.type === 'entree').reduce((s, d) => s + d.montant_fcfa, 0)
      const sorties = manuelles.filter((d) => d.type !== 'entree').reduce((s, d) => s + d.montant_fcfa, 0)
      const detailCaravanes = caravanes.rows.map((c) => ({
        id: c.id, destination: c.destination, date_depart: String(c.date_depart).slice(0, 10),
        montant_fcfa: c.montant_fcfa == null ? null : Number(c.montant_fcfa),
        reduction_carte: Number(c.reduction_carte), inscrits: Number(c.inscrits), payes: Number(c.payes),
        attendu: Number(c.attendu), collecte: Number(c.collecte), reductions: Number(c.reductions),
        reste: Number(c.attendu) - Number(c.collecte)
      }))
      // Budget de l'amicale : cotisations + cartes + entrées manuelles.
      // Les caravanes sont hors budget (argent du chauffeur), voir ci-dessous.
      const entrees = {
        cotisations: Number(cotisations.rows[0].total), cotisations_n: Number(cotisations.rows[0].n),
        cartes: Number(cartes.rows[0].n) * PRIX_CARTE_FCFA, cartes_n: Number(cartes.rows[0].n),
        manuelles: entreesManuelles
      }
      entrees.total = entrees.cotisations + entrees.cartes + entrees.manuelles
      const caravanesHorsBudget = {
        collecte: detailCaravanes.reduce((s, c) => s + c.collecte, 0),
        attendu: detailCaravanes.reduce((s, c) => s + c.attendu, 0),
        reductions: detailCaravanes.reduce((s, c) => s + c.reductions, 0)
      }
      caravanesHorsBudget.reste = caravanesHorsBudget.attendu - caravanesHorsBudget.collecte
      return reponse(200, {
        entrees, caravanes: detailCaravanes, caravanes_hors_budget: caravanesHorsBudget,
        depenses: manuelles, lignes: manuelles,
        total_depenses: sorties, solde: entrees.total - sorties
      })
    }
    if (event.httpMethod === 'POST') {
      const corps = lireCorps(event)
      const action = nettoyerTexte(corps.action)
      if (action === 'ajouter' || action === 'modifier') {
        const v = valider(corps)
        if (v.erreur) return erreur(v.erreur, 400)
        if (action === 'ajouter') {
          const res = await pool.query(
            `INSERT INTO depenses (date_depense, libelle, categorie, montant_fcfa, type)
             VALUES ($1,$2,$3,$4,$5) RETURNING id, date_depense, libelle, categorie, montant_fcfa, type`,
            [v.date, v.libelle, v.categorie, v.montant, v.type])
          return reponse(200, { depense: ligne(res.rows[0]), ligne: ligne(res.rows[0]) })
        }
        const id = Number(corps.id)
        if (!id) return erreur('Ligne introuvable.', 400)
        const res = await pool.query(
          `UPDATE depenses SET date_depense=$2, libelle=$3, categorie=$4, montant_fcfa=$5, type=$6
           WHERE id=$1 RETURNING id, date_depense, libelle, categorie, montant_fcfa, type`,
          [id, v.date, v.libelle, v.categorie, v.montant, v.type])
        if (!res.rows.length) return erreur('Ligne introuvable.', 404)
        return reponse(200, { depense: ligne(res.rows[0]), ligne: ligne(res.rows[0]) })
      }
      if (action === 'supprimer') {
        const id = Number(corps.id)
        if (!id) return erreur('Ligne introuvable.', 400)
        await pool.query(`DELETE FROM depenses WHERE id=$1`, [id])
        return reponse(200, { supprime: true })
      }
      return erreur('Action inconnue.', 400)
    }
    return erreur('Méthode non autorisée.', 405)
  } catch (e) {
    return erreur(e.message || 'Une erreur est survenue.', 500)
  }
}
