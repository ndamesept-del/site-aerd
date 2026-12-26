import { useEffect, useState } from 'react'
import { formatDate, formatMontant } from '../data.js'
import { api } from '../api.js'
import Modale from '../components/Modale.jsx'

// Budget de l'amicale : cotisations + cartes + lignes manuelles du bureau
// (entrées hors site, sorties, ajustements explicites), modifiables et
// supprimables pour rectifier et coller à la caisse réelle. L'argent des
// caravanes n'est pas celui de l'amicale, il paie le chauffeur : bloc
// séparé hors budget, au prix réel avec réduction carte, jamais additionné
// au solde.
const CATEGORIES = {
  sortie: ['Carburant', 'Chauffeur', 'Aide sociale', 'Impression', 'Événement', 'Autre'],
  entree: ['Don', 'Subvention', 'Autre'],
  ajustement_plus: ['Ajustement', 'Correction'],
  ajustement_moins: ['Ajustement', 'Correction']
}
const LIBELLES_TYPE = {
  sortie: 'Sortie (dépense)',
  entree: 'Entrée (argent reçu hors site)',
  ajustement_plus: 'Ajustement + (la caisse a plus que le site)',
  ajustement_moins: 'Ajustement − (la caisse a moins que le site)'
}
function versTypeServeur(t) { return t === 'entree' || t === 'ajustement_plus' ? 'entree' : 'sortie' }
function dateAujourdhui() { return new Date().toISOString().slice(0, 10) }

export default function BureauBudget({ onAccesRefuse }) {
  const [donnees, setDonnees] = useState(null)
  const [charge, setCharge] = useState(true)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')
  const [type, setType] = useState('sortie')
  const [date, setDate] = useState(dateAujourdhui())
  const [libelle, setLibelle] = useState('')
  const [montant, setMontant] = useState('')
  const [categorie, setCategorie] = useState('Autre')
  const [enCours, setEnCours] = useState(false)
  const [aSupprimer, setASupprimer] = useState(null)
  const [aModifier, setAModifier] = useState(null)

  const gererErreur = (err, defaut) => {
    if (err.status === 401 && onAccesRefuse) { onAccesRefuse(); return }
    setErreur(err.message || defaut)
  }
  const charger = async () => {
    setCharge(true); setErreur('')
    try { setDonnees(await api.budget()) }
    catch (err) { gererErreur(err, 'Impossible de charger le budget.') }
    finally { setCharge(false) }
  }
  useEffect(() => { charger() }, []) // eslint-disable-line

  const changerType = (t) => { setType(t); setCategorie(CATEGORIES[t][CATEGORIES[t].length - 1] === 'Autre' ? 'Autre' : CATEGORIES[t][0]) }

  const valider = (lib, mont) => {
    if (!lib.trim()) return 'Écris le motif, par exemple « Don de M. X » ou « Carburant caravane ».'
    if (!Number.isInteger(Number(mont)) || Number(mont) <= 0) return 'Le montant doit être un nombre entier supérieur à 0.'
    return ''
  }

  const ajouter = async (e) => {
    e.preventDefault(); setErreur(''); setMessage('')
    const pb = valider(libelle, montant)
    if (pb) { setErreur(pb); return }
    setEnCours(true)
    try {
      await api.ajouterLigneBudget({ date, libelle: libelle.trim(), montant_fcfa: Number(montant), categorie, type: versTypeServeur(type) })
      setMessage('Ligne ajoutée, solde recalculé.'); setLibelle(''); setMontant(''); charger()
    } catch (err) { gererErreur(err, 'Une erreur est survenue.') }
    finally { setEnCours(false) }
  }

  const enregistrerModification = async (e) => {
    e.preventDefault(); setErreur(''); setMessage('')
    const pb = valider(aModifier.libelle, aModifier.montant_fcfa)
    if (pb) { setErreur(pb); return }
    try {
      await api.modifierLigneBudget(aModifier.id, {
        date: aModifier.date, libelle: aModifier.libelle.trim(),
        montant_fcfa: Number(aModifier.montant_fcfa), categorie: aModifier.categorie, type: aModifier.type
      })
      setMessage('Ligne corrigée, solde recalculé.'); setAModifier(null); charger()
    } catch (err) { gererErreur(err, 'Une erreur est survenue.') }
  }

  const confirmerSuppression = async () => {
    if (!aSupprimer) return
    setErreur(''); setMessage('')
    try {
      await api.supprimerLigneBudget(aSupprimer.id)
      setMessage('Ligne supprimée, solde recalculé.'); setASupprimer(null); charger()
    } catch (err) { gererErreur(err, 'Une erreur est survenue.'); setASupprimer(null) }
  }

  const entrees = donnees?.entrees || { cotisations: 0, cartes: 0, manuelles: 0, total: 0 }
  const lignes = donnees?.lignes || donnees?.depenses || []
  const caravanes = donnees?.caravanes || []
  const caravanesHorsBudget = donnees?.caravanes_hors_budget || {
    collecte: caravanes.reduce((s, c) => s + (c.collecte || 0), 0),
    attendu: caravanes.reduce((s, c) => s + (c.attendu || 0), 0),
    reductions: caravanes.reduce((s, c) => s + (c.reductions || 0), 0)
  }
  if (caravanesHorsBudget.reste == null) caravanesHorsBudget.reste = caravanesHorsBudget.attendu - caravanesHorsBudget.collecte

  return (
    <div>
      <h3>Budget de l’amicale</h3>
      <p>
        Les entrées du site sont calculées toutes seules : cotisations et cartes payées. Le bureau garde le
        contrôle : il peut ajouter une entrée reçue hors site, une sortie, ou un ajustement explicite, et
        corriger ou supprimer chaque ligne manuelle pour que le solde corresponde exactement à la caisse réelle.
      </p>
      <p className="aide">
        Attention : l’argent des caravanes n’est pas l’argent de l’amicale et ne fait pas partie de ce budget.
        Le prix de la caravane est fixé en fonction du chauffeur, et cet argent sert à le payer. Il est affiché
        plus bas, dans un bloc séparé, seulement pour informer le bureau. Si l’amicale gagne un jour quelque
        chose sur une caravane, le bureau l’ajoutera comme entrée manuelle, avec le motif écrit.
      </p>
      {message && <p className="message-ok">{message}</p>}
      {erreur && <p className="message-erreur">{erreur}</p>}
      {charge && <p className="chargement">Chargement…</p>}
      {!charge && donnees && (
        <>
          <div className="stats">
            <div className="stat"><div className="nombre">{formatMontant(entrees.total)}</div><div className="libelle">entrées de l’amicale</div></div>
            <div className="stat"><div className="nombre">{formatMontant(donnees.total_depenses)}</div><div className="libelle">sorties au total</div></div>
            <div className="stat"><div className="nombre">{formatMontant(donnees.solde)}</div><div className="libelle">solde de l’amicale</div></div>
          </div>

          <h3 style={{ marginTop: 20 }}>Ce qui entre dans le budget de l’amicale</h3>
          <div className="rangee"><div className="nom">Cotisations payées{entrees.cotisations_n != null ? ` (${entrees.cotisations_n})` : ''}</div><div>{formatMontant(entrees.cotisations)}</div></div>
          <div className="rangee"><div className="nom">Cartes de membres payées{entrees.cartes_n != null ? ` (${entrees.cartes_n} × 1 000 FCFA)` : ''}</div><div>{formatMontant(entrees.cartes)}</div></div>
          <div className="rangee"><div className="nom">Entrées manuelles du bureau (dons, ajustements +…)</div><div>{formatMontant(entrees.manuelles || 0)}</div></div>
          <p className="aide">
            Solde de l’amicale = cotisations + cartes + entrées manuelles − sorties et ajustements.
            Ne ressaisis pas en manuel une cotisation ou une carte déjà comptée ici, sinon elle sera comptée deux fois.
            Et ne mets pas l’argent des caravanes dans ce budget, il paie le chauffeur.
          </p>

          {caravanes.length > 0 && (
            <>
              <h3 style={{ marginTop: 20 }}>Caravanes, argent du chauffeur, hors budget de l’amicale</h3>
              <p className="aide">
                Cet argent ne s’additionne jamais au solde de l’amicale. Il sert seulement à savoir combien
                on a collecté et combien il reste à collecter pour payer le chauffeur.
                Au total : attendu {formatMontant(caravanesHorsBudget.attendu)} pour les inscrits actifs,
                collecté {formatMontant(caravanesHorsBudget.collecte)},
                reste à collecter {formatMontant(caravanesHorsBudget.reste)}.
                {caravanesHorsBudget.reductions > 0 && <> Réductions carte déjà déduites : {formatMontant(caravanesHorsBudget.reductions)}.</>}
              </p>
              {caravanes.map((c) => (
                <div className="rangee" key={c.id}>
                  <div className="nom">
                    {formatDate(c.date_depart)} — {c.destination}
                    {c.reduction_carte > 0 && <span className="badge badge-exemple">★ réduction carte {formatMontant(c.reduction_carte)}</span>}
                    <div className="aide">{c.payes} payé(s) sur {c.inscrits} inscrit(s){c.reductions > 0 ? `, réductions déduites ${formatMontant(c.reductions)}` : ''}</div>
                  </div>
                  <div>collecté {formatMontant(c.collecte)} / attendu {formatMontant(c.attendu)}{c.reste > 0 ? `, reste ${formatMontant(c.reste)}` : ''}</div>
                </div>
              ))}
            </>
          )}

          <h3 style={{ marginTop: 20 }}>Ajouter une ligne manuelle</h3>
          <p className="aide">
            Entrée hors site, dépense, ou ajustement si la caisse réelle ne correspond pas au site.
            L’ajustement reste visible dans la liste, avec son motif, on ne modifie jamais un total en cachette.
          </p>
          <form className="formulaire" onSubmit={ajouter}>
            <div className="grille-champs">
              <div className="champ">
                <label htmlFor="ligne-type">Type</label>
                <select id="ligne-type" value={type} onChange={(e) => changerType(e.target.value)}>
                  {Object.entries(LIBELLES_TYPE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div className="champ">
                <label htmlFor="ligne-date">Date</label>
                <input id="ligne-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div className="champ">
                <label htmlFor="ligne-categorie">Catégorie</label>
                <select id="ligne-categorie" value={categorie} onChange={(e) => setCategorie(e.target.value)}>
                  {CATEGORIES[type].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="champ">
                <label htmlFor="ligne-montant">Montant (FCFA)</label>
                <input id="ligne-montant" type="number" min="1" step="1" value={montant} onChange={(e) => setMontant(e.target.value)} placeholder="Ex : 15000" required />
              </div>
            </div>
            <div className="champ">
              <label htmlFor="ligne-libelle">Motif</label>
              <input id="ligne-libelle" type="text" value={libelle} onChange={(e) => setLibelle(e.target.value)} placeholder="Ex : Ajustement, caisse comptée le 26 décembre" maxLength={120} required />
            </div>
            <div className="actions">
              <button type="submit" className="bouton bouton-bleu" disabled={enCours}>{enCours ? 'Ajout…' : 'Ajouter cette ligne'}</button>
            </div>
          </form>

          <h3 style={{ marginTop: 20 }}>Lignes manuelles du bureau ({lignes.length})</h3>
          {lignes.length === 0 && <p className="vide">Aucune ligne manuelle pour le moment.</p>}
          {lignes.map((d) => (
            <div className="rangee" key={d.id}>
              <div className="nom">
                {formatDate(d.date)} — {d.libelle} <span className="badge">{d.categorie}</span>{' '}
                <span className="badge">{d.type === 'entree' ? 'Entrée +' : 'Sortie −'}</span>
              </div>
              <div>
                {d.type === 'entree' ? '+' : '−'} {formatMontant(d.montant_fcfa)}{' '}
                <button type="button" className="bouton-discret" onClick={() => setAModifier({ ...d })}>Modifier</button>{' '}
                <button type="button" className="bouton-discret bouton-danger" onClick={() => setASupprimer(d)}>Supprimer</button>
              </div>
            </div>
          ))}
        </>
      )}

      {aModifier && (
        <Modale titre="Corriger cette ligne" onFermer={() => setAModifier(null)}>
          <form className="formulaire" onSubmit={enregistrerModification}>
            <div className="grille-champs">
              <div className="champ">
                <label>Type</label>
                <select value={aModifier.type} onChange={(e) => setAModifier({ ...aModifier, type: e.target.value })}>
                  <option value="entree">Entrée +</option>
                  <option value="sortie">Sortie −</option>
                </select>
              </div>
              <div className="champ">
                <label>Date</label>
                <input type="date" value={aModifier.date} onChange={(e) => setAModifier({ ...aModifier, date: e.target.value })} required />
              </div>
              <div className="champ">
                <label>Catégorie</label>
                <select value={aModifier.categorie} onChange={(e) => setAModifier({ ...aModifier, categorie: e.target.value })}>
                  {['Carburant', 'Chauffeur', 'Aide sociale', 'Impression', 'Événement', 'Don', 'Subvention', 'Ajustement', 'Correction', 'Autre'].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="champ">
                <label>Montant (FCFA)</label>
                <input type="number" min="1" step="1" value={aModifier.montant_fcfa} onChange={(e) => setAModifier({ ...aModifier, montant_fcfa: e.target.value })} required />
              </div>
            </div>
            <div className="champ">
              <label>Motif</label>
              <input type="text" value={aModifier.libelle} onChange={(e) => setAModifier({ ...aModifier, libelle: e.target.value })} maxLength={120} required />
            </div>
            <div className="actions">
              <button type="submit" className="bouton bouton-bleu">Enregistrer la correction</button>{' '}
              <button type="button" className="bouton-discret" onClick={() => setAModifier(null)}>Annuler</button>
            </div>
          </form>
        </Modale>
      )}

      {aSupprimer && (
        <Modale titre="Supprimer cette ligne ?" onFermer={() => setASupprimer(null)}>
          <p><strong>{aSupprimer.libelle}</strong> — {aSupprimer.type === 'entree' ? '+' : '−'} {formatMontant(aSupprimer.montant_fcfa)} — {formatDate(aSupprimer.date)}.</p>
          <p>La ligne sera retirée du budget, et le solde sera recalculé.</p>
          <div className="actions">
            <button type="button" className="bouton bouton-bleu" onClick={confirmerSuppression}>Oui, supprimer</button>{' '}
            <button type="button" className="bouton-discret" onClick={() => setASupprimer(null)}>Annuler</button>
          </div>
        </Modale>
      )}
    </div>
  )
}
