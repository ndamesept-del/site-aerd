import { useEffect, useState } from 'react'
import { formatDate, formatHeure, formatMontant, lieuDepartParDefaut, normaliserTelephone } from '../data.js'
import { api } from '../api.js'
import Modale from '../components/Modale.jsx'
import { telechargerCsv, nomFichierPropre } from '../exportCsv.js'

// Réduction carte : propre à chaque caravane, activée par le bureau
// (reduction_carte, 0 = pas de réduction sur cette caravane). Le badge
// ★ Carte reste informatif même sans réduction.
function reductionCaravane(caravane) {
  const r = Number(caravane.reduction_carte || 0)
  return r > 0 && caravane.montant_fcfa != null && caravane.montant_fcfa > r ? r : 0
}

function montantDu(caravane, inscription) {
  if (caravane.montant_fcfa == null) return null
  const reduction = reductionCaravane(caravane)
  return inscription.a_carte_payee && reduction > 0
    ? caravane.montant_fcfa - reduction
    : caravane.montant_fcfa
}

// Reçu de paiement : image PNG générée dans le navigateur, sans
// dépendance. Le serveur a déjà vérifié le téléphone et le statut payé.
function telechargerRecuPng(recu) {
  const canvas = document.createElement('canvas')
  canvas.width = 900
  canvas.height = 1150
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, 900, 1150)
  ctx.strokeStyle = '#1d4ed8'
  ctx.lineWidth = 6
  ctx.strokeRect(24, 24, 852, 1102)
  const centre = (texte, y, police, couleur) => {
    ctx.font = police
    ctx.fillStyle = couleur
    ctx.textAlign = 'center'
    ctx.fillText(texte, 450, y)
  }
  const ligne = (etiquette, valeur, y) => {
    ctx.textAlign = 'left'
    ctx.font = '30px sans-serif'
    ctx.fillStyle = '#555555'
    ctx.fillText(etiquette, 90, y)
    ctx.font = 'bold 32px sans-serif'
    ctx.fillStyle = '#111111'
    ctx.fillText(String(valeur || '—'), 90, y + 44)
  }
  const dessiner = () => {
    centre('AERD', 210, 'bold 64px sans-serif', '#1d4ed8')
    centre('Amicale des étudiants ressortissants', 258, '28px sans-serif', '#444444')
    centre('de Diourbel et Bambey à l’UAM', 296, '28px sans-serif', '#444444')
    centre('REÇU DE PAIEMENT — CARAVANE', 372, 'bold 38px sans-serif', '#111111')
    let y = 470
    ligne('Nom', recu.prenom + ' ' + recu.nom, y); y += 110
    ligne('Destination', recu.destination, y); y += 110
    ligne('Départ', formatDate(recu.date_depart) + ' à ' + formatHeure(recu.heure_depart), y); y += 110
    if (recu.lieu_depart) { ligne('Lieu de départ', recu.lieu_depart, y); y += 110 }
    ligne('Montant payé', recu.montant_paye == null ? '—' : formatMontant(recu.montant_paye) + (recu.reduction_carte ? ' (carte de membre, -' + formatMontant(recu.reduction_carte) + ')' : ''), y); y += 110
    ligne('Téléphone', recu.telephone_masque, y); y += 110
    centre('✓ PAYÉ', y + 10, 'bold 54px sans-serif', '#15803d')
    centre('Reçu généré le ' + new Date().toLocaleDateString('fr-FR'), 1060, '26px sans-serif', '#666666')
    const a = document.createElement('a')
    a.href = canvas.toDataURL('image/png')
    a.download = 'recu-' + (recu.prenom + '-' + recu.nom + '-' + recu.destination).replace(/\s+/g, '-').toLowerCase() + '.png'
    a.click()
  }
  const logo = new Image()
  logo.onload = () => { ctx.drawImage(logo, 390, 48, 120, 120); dessiner() }
  logo.onerror = dessiner
  logo.src = '/Logo_AERD_UAM.png'
}


function telephoneMasque(telephone) {
  const chiffres = String(telephone || '').replace(/\D/g, '')
  const tel9 = chiffres.slice(-9)
  return tel9.length >= 9 ? tel9.slice(0, 2) + ' *** ** ' + tel9.slice(-2) : '—'
}

function telechargerRecuBureau(caravane, inscription) {
  const reduction = inscription.a_carte_payee ? reductionCaravane(caravane) : 0
  telechargerRecuPng({
    prenom: inscription.prenom,
    nom: inscription.nom,
    destination: caravane.destination,
    date_depart: caravane.date_depart,
    heure_depart: caravane.heure_depart,
    lieu_depart: caravane.lieu_depart || lieuDepartParDefaut(caravane.destination),
    montant_paye: montantDu(caravane, inscription),
    reduction_carte: reduction,
    telephone_masque: telephoneMasque(inscription.telephone)
  })
}

function badgeStatut(statut) {
  if (statut === 'payé') return <span className="badge badge-paye">Payé</span>
  if (statut === 'désisté') return <span className="badge badge-desiste">Désisté</span>
  return <span className="badge badge-inscrit">Inscrit</span>
}

function FormulaireCaravane({ chauffeurs, onCree, onAnnuler }) {
  const [envoi, setEnvoi] = useState(false)
  const [erreur, setErreur] = useState('')
  const [form, setForm] = useState({
    date_depart: '',
    heure_depart: '08:00',
    destination: '',
    lieu_depart: '',
    numero_wave_responsable: '',
    montant_fcfa: '',
    reduction_carte_active: false,
    reduction_carte: '500',
    nombre_places: '',
    chauffeur_id: '',
    nouveau_chauffeur: false,
    nc_prenom: '',
    nc_nom: '',
    nc_telephone: ''
  })

  const changer = (cle) => (e) => setForm({ ...form, [cle]: e.target.value })

  // Quand la destination change, le lieu de départ se remplit tout seul
  // s'il est encore vide (UAM pour Diourbel/Bambey, Gouvernance de Diourbel
  // pour Dakar). Le bureau peut toujours le modifier ensuite.
  const changerDestination = (e) => {
    const destination = e.target.value
    setForm((ancien) => ({
      ...ancien,
      destination,
      lieu_depart: ancien.lieu_depart === '' ? lieuDepartParDefaut(destination) : ancien.lieu_depart
    }))
  }

  const creer = async (e) => {
    e.preventDefault()
    setErreur('')
    setEnvoi(true)
    try {
      const donnees = {
        date_depart: form.date_depart,
        heure_depart: form.heure_depart || '08:00',
        destination: form.destination,
        lieu_depart: form.lieu_depart,
        numero_wave_responsable: normaliserTelephone(form.numero_wave_responsable),
        montant_fcfa: form.montant_fcfa === '' ? null : Number(form.montant_fcfa),
        reduction_carte: form.reduction_carte_active ? Number(form.reduction_carte || 0) : 0,
        nombre_places: form.nombre_places === '' ? null : Number(form.nombre_places)
      }
      if (form.nouveau_chauffeur) {
        donnees.nouveau_chauffeur = {
          prenom: form.nc_prenom,
          nom: form.nc_nom,
          telephone: normaliserTelephone(form.nc_telephone)
        }
      } else if (form.chauffeur_id) {
        donnees.chauffeur_id = Number(form.chauffeur_id)
      }
      await api.creerCaravane(donnees)
      onCree(form.destination, form.date_depart, form.heure_depart)
    } catch (err) {
      setErreur(err.message || 'Impossible de créer cette caravane.')
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <form className="formulaire" onSubmit={creer}>
      {erreur && <p className="message-erreur">{erreur}</p>}
      <div className="grille-champs">
        <div className="champ">
          <label htmlFor="car-date">Date de départ</label>
          <input id="car-date" type="date" value={form.date_depart} onChange={changer('date_depart')} required />
        </div>
        <div className="champ">
          <label htmlFor="car-heure">Heure de départ</label>
          <input id="car-heure" type="time" value={form.heure_depart} onChange={changer('heure_depart')} required />
          <p className="aide">Les désistements ferment 24 h avant cette heure.</p>
        </div>
        <div className="champ">
          <label htmlFor="car-destination">Destination</label>
          <input
            id="car-destination"
            value={form.destination}
            onChange={changerDestination}
            placeholder="Ex : Diourbel"
            required
          />
        </div>
        <div className="champ">
          <label htmlFor="car-lieu">Lieu de départ</label>
          <input
            id="car-lieu"
            value={form.lieu_depart}
            onChange={changer('lieu_depart')}
            placeholder="Ex : UAM, Diamniadio"
          />
          <p className="aide">
            Se remplit tout seul selon la destination : UAM pour Diourbel ou Bambey, Gouvernance de
            Diourbel pour Dakar. Tu peux le modifier.
          </p>
        </div>
        <div className="champ">
          <label htmlFor="car-wave">Numéro Wave du responsable (pour recevoir les paiements)</label>
          <input
            id="car-wave"
            type="tel"
            value={form.numero_wave_responsable}
            onChange={changer('numero_wave_responsable')}
            placeholder="Ex : 77 000 00 00"
            required
          />
        </div>
        <div className="champ">
          <label htmlFor="car-montant">Montant par place (FCFA)</label>
          <input
            id="car-montant"
            type="number"
            min="0"
            step="500"
            value={form.montant_fcfa}
            onChange={changer('montant_fcfa')}
            placeholder="Ex : 7500"
          />
          <p className="aide">Ce montant s’affiche sur le site public, à côté du numéro de paiement.</p>
        </div>
        <div className="champ">
          <label htmlFor="car-reduction-active">Réduction carte de membre sur cette caravane</label>
          <select
            id="car-reduction-active"
            value={form.reduction_carte_active ? 'oui' : 'non'}
            onChange={(e) => setForm({ ...form, reduction_carte_active: e.target.value === 'oui' })}
          >
            <option value="non">Non, pas de réduction</option>
            <option value="oui">Oui, réduction pour les cartes payées</option>
          </select>
          <p className="aide">La réduction ne vaut que pour cette caravane, pas pour toutes.</p>
        </div>
        {form.reduction_carte_active && (
          <div className="champ">
            <label htmlFor="car-reduction">Montant de la réduction (FCFA)</label>
            <input
              id="car-reduction"
              type="number"
              min="0"
              step="100"
              value={form.reduction_carte}
              onChange={changer('reduction_carte')}
              placeholder="Ex : 500"
            />
          </div>
        )}
        <div className="champ">
          <label htmlFor="car-places">Nombre de places</label>
          <input
            id="car-places"
            type="number"
            min="1"
            step="1"
            value={form.nombre_places}
            onChange={changer('nombre_places')}
            placeholder="Ex : 30"
          />
          <p className="aide">Quand les inscriptions atteignent ce nombre, plus personne ne peut s’inscrire. Laisse vide pour un nombre de places illimité.</p>
        </div>
        <div className="champ">
          <label htmlFor="car-chauffeur">Chauffeur</label>
          <select
            id="car-chauffeur"
            value={form.nouveau_chauffeur ? 'nouveau' : form.chauffeur_id}
            onChange={(e) => {
              if (e.target.value === 'nouveau') setForm({ ...form, chauffeur_id: '', nouveau_chauffeur: true })
              else if (e.target.value === '') setForm({ ...form, chauffeur_id: '', nouveau_chauffeur: false })
              else setForm({ ...form, chauffeur_id: e.target.value, nouveau_chauffeur: false })
            }}
          >
            <option value="">Pas encore désigné</option>
            {chauffeurs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.prenom} {c.nom} — {c.telephone}
              </option>
            ))}
            <option value="nouveau">Nouveau chauffeur (pas dans l’annuaire)</option>
          </select>
          <p className="aide">Choisis un chauffeur de l’annuaire, ou ajoute-en un nouveau ici.</p>
        </div>
      </div>

      {form.nouveau_chauffeur && (
        <div className="grille-champs">
          <div className="champ">
            <label htmlFor="car-nc-prenom">Prénom du chauffeur</label>
            <input id="car-nc-prenom" value={form.nc_prenom} onChange={changer('nc_prenom')} required />
          </div>
          <div className="champ">
            <label htmlFor="car-nc-nom">Nom du chauffeur</label>
            <input id="car-nc-nom" value={form.nc_nom} onChange={changer('nc_nom')} required />
          </div>
          <div className="champ">
            <label htmlFor="car-nc-tel">Numéro du chauffeur</label>
            <input id="car-nc-tel" type="tel" value={form.nc_telephone} onChange={changer('nc_telephone')} required />
          </div>
        </div>
      )}

      <div className="actions">
        <button type="submit" className="bouton bouton-plein" disabled={envoi}>
          {envoi ? 'Création…' : 'Créer cette caravane'}
        </button>
        <button type="button" className="bouton bouton-secondaire bouton-plein" onClick={onAnnuler}>
          Annuler
        </button>
      </div>
    </form>
  )
}

// Si le mot de passe des caravanes change, le jeton gardé dans le
// navigateur devient périmé : le serveur refuse l'accès (401). Dans ce
// cas, on revient au formulaire du mot de passe au lieu de rester bloqué
// sur « Accès refusé » sans pouvoir retaper le mot de passe.
export default function BureauCaravanes({ onAccesRefuse }) {
  const [caravanes, setCaravanes] = useState([])
  const [chauffeurs, setChauffeurs] = useState([])
  const [charge, setCharge] = useState(true)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')
  const [modaleCreation, setModaleCreation] = useState(false)
  const [actionEnCours, setActionEnCours] = useState(null)
  // Confirmation en pop-up : { inscription, action: 'paye' | 'attente' | 'retirer' } ou null
  const [aConfirmer, setAConfirmer] = useState(null)
  const [caravaneASupprimer, setCaravaneASupprimer] = useState(null)
  // Recherche dans la liste des inscrits, une par caravane :
  // { [caravane_id]: texte } pour retrouver vite qui a payé.
  const [recherches, setRecherches] = useState({})

  const charger = async () => {
    setErreur('')
    try {
      const [dataCaravanes, dataChauffeurs] = await Promise.all([
        api.caravanesBureau(),
        api.chauffeurs('')
      ])
      setCaravanes(dataCaravanes.caravanes || [])
      setChauffeurs(dataChauffeurs.chauffeurs || [])
    } catch (err) {
      if (err.status === 401 && onAccesRefuse) {
        onAccesRefuse()
        return
      }
      setErreur(err.message || 'Impossible de charger les caravanes.')
    } finally {
      setCharge(false)
    }
  }

  useEffect(() => {
    charger()
  }, [])

  const apresCreation = (destination, date_depart, heure_depart) => {
    setMessage('Caravane créée : ' + destination + ', le ' + formatDate(date_depart) + ' à ' + formatHeure(heure_depart) + '.')
    setModaleCreation(false)
    charger()
  }

  const confirmerAction = async () => {
    if (!aConfirmer) return
    const { inscription, action } = aConfirmer
    setErreur('')
    setMessage('')
    setActionEnCours(inscription.id + '-' + action)
    try {
      if (action === 'paye') {
        await api.marquerPaye(inscription.id)
        setMessage('Paiement confirmé pour ' + inscription.prenom + ' ' + inscription.nom + '.')
      } else if (action === 'attente') {
        await api.remettreEnAttente(inscription.id)
        setMessage(inscription.prenom + ' ' + inscription.nom + ' est remis(e) en attente de paiement. Il ou elle reste inscrit(e) à la caravane.')
      } else {
        await api.retirerInscription(inscription.id)
        setMessage(inscription.prenom + ' ' + inscription.nom + ' a été retiré(e) de la caravane.')
      }
      setAConfirmer(null)
      charger()
    } catch (err) {
      if (err.status === 401 && onAccesRefuse) {
        onAccesRefuse()
        return
      }
      setErreur(err.message || 'Une erreur est survenue.')
      setAConfirmer(null)
    } finally {
      setActionEnCours(null)
    }
  }

  const confirmerSuppression = async () => {
    if (!caravaneASupprimer) return
    setErreur('')
    setMessage('')
    setActionEnCours('supprimer-' + caravaneASupprimer.id)
    try {
      await api.supprimerCaravane(caravaneASupprimer.id)
      setMessage('Caravane supprimée : ' + caravaneASupprimer.destination + ', le ' + formatDate(caravaneASupprimer.date_depart) + '.')
      setCaravaneASupprimer(null)
      charger()
    } catch (err) {
      if (err.status === 401 && onAccesRefuse) { onAccesRefuse(); return }
      setErreur(err.message || 'Impossible de supprimer cette caravane.')
      setCaravaneASupprimer(null)
    } finally { setActionEnCours(null) }
  }

  const basculerReduction = async (c) => {
    const nouvelle = reductionCaravane(c) > 0 || Number(c.reduction_carte || 0) > 0 ? 0 : 500
    setErreur(''); setMessage('')
    setActionEnCours('reduction-' + c.id)
    try {
      await api.modifierReductionCaravane(c.id, nouvelle)
      setMessage(nouvelle > 0
        ? 'Réduction carte de 500 FCFA activée sur la caravane ' + c.destination + '.'
        : 'Réduction carte désactivée sur la caravane ' + c.destination + '.')
      charger()
    } catch (err) {
      if (err.status === 401 && onAccesRefuse) { onAccesRefuse(); return }
      setErreur(err.message || 'Impossible de modifier la réduction de cette caravane.')
    } finally { setActionEnCours(null) }
  }

  return (
    <div>
      <h3>Caravanes</h3>
      <p>
        Crée la caravane ici : les membres s’inscrivent ensuite tout seuls sur le site public.
        Quand un membre a payé par Wave ou Orange Money, coche « Payé ». Si tu marques quelqu’un
        payé par erreur, « Remettre en attente » corrige sans le retirer de la liste. Si quelqu’un
        se désiste, retire-le de la liste.
      </p>

      <div className="banniere-avertissement">
        <strong>Règle : les désistements ferment 24 heures avant le départ,</strong> pour ne pas retarder
        la caravane.
      </div>

      {message && <p className="message-ok">{message}</p>}
      {erreur && <p className="message-erreur">{erreur}</p>}

      <div className="actions">
        <button type="button" className="bouton bouton-bleu" onClick={() => setModaleCreation(true)}>
          Créer une caravane
        </button>
      </div>

      {modaleCreation && (
        <Modale titre="Nouvelle caravane" onFermer={() => setModaleCreation(false)}>
          <FormulaireCaravane
            chauffeurs={chauffeurs}
            onCree={apresCreation}
            onAnnuler={() => setModaleCreation(false)}
          />
        </Modale>
      )}

      {aConfirmer && (
        <Modale
          titre={aConfirmer.action === 'paye' ? 'Confirmer le paiement' : aConfirmer.action === 'attente' ? 'Remettre en attente' : 'Retirer de la caravane'}
          onFermer={() => setAConfirmer(null)}
        >
          {aConfirmer.action === 'paye' ? (
            <p>
              <strong>{aConfirmer.inscription.prenom} {aConfirmer.inscription.nom}</strong> a payé sa place
              par Wave ou Orange Money ? Confirme seulement si tu as bien reçu l’argent.
            </p>
          ) : aConfirmer.action === 'attente' ? (
            <p>
              Remettre <strong>{aConfirmer.inscription.prenom} {aConfirmer.inscription.nom}</strong> en
              attente de paiement ? Il ou elle reste inscrit(e) à la caravane, mais ne sera plus
              marqué(e) « Payé ». Fais-le seulement si le paiement n’a pas été reçu.
            </p>
          ) : (
            <p>
              Retirer <strong>{aConfirmer.inscription.prenom} {aConfirmer.inscription.nom}</strong> de
              la caravane ? Il ou elle ne sera plus inscrit(e).
            </p>
          )}
          <div className="actions">
            <button
              type="button"
              className={'bouton bouton-plein' + (aConfirmer.action === 'retirer' ? ' bouton-danger' : '')}
              disabled={!!actionEnCours}
              onClick={confirmerAction}
            >
              {actionEnCours ? 'Enregistrement…' : aConfirmer.action === 'paye' ? 'Oui, c’est payé' : aConfirmer.action === 'attente' ? 'Oui, remettre en attente' : 'Retirer'}
            </button>
            <button
              type="button"
              className="bouton bouton-secondaire bouton-plein"
              onClick={() => setAConfirmer(null)}
            >
              Annuler
            </button>
          </div>
        </Modale>
      )}

      {caravaneASupprimer && (
        <Modale titre="Supprimer cette caravane" onFermer={() => setCaravaneASupprimer(null)}>
          <p>
            Supprimer définitivement la caravane <strong>{caravaneASupprimer.destination}</strong> du{' '}
            <strong>{formatDate(caravaneASupprimer.date_depart)}</strong> à {formatHeure(caravaneASupprimer.heure_depart)} ?
          </p>
          <p>
            {(caravaneASupprimer.inscriptions || []).filter((i) => i.statut !== 'désisté').length} inscription(s) active(s)
            seront aussi supprimées. Cette action est définitive, on ne peut pas revenir en arrière.
          </p>
          <div className="actions">
            <button type="button" className="bouton bouton-plein bouton-danger" disabled={!!actionEnCours} onClick={confirmerSuppression}>
              {actionEnCours ? 'Suppression…' : 'Oui, supprimer la caravane'}
            </button>
            <button type="button" className="bouton bouton-secondaire bouton-plein" onClick={() => setCaravaneASupprimer(null)}>
              Annuler
            </button>
          </div>
        </Modale>
      )}

      <div style={{ marginTop: 20 }}>
        {charge && <p className="chargement">Chargement…</p>}
        {!charge && caravanes.length === 0 && (
          <p className="vide">Aucune caravane pour le moment. Crée une caravane pour ouvrir les inscriptions.</p>
        )}
        {!charge &&
          caravanes.map((c) => {
            const actifs = (c.inscriptions || []).filter((i) => i.statut !== 'désisté')
            const payes = actifs.filter((i) => i.statut === 'payé').length
            const desistes = (c.inscriptions || []).filter((i) => i.statut === 'désisté')
            const q = (recherches[c.id] || '').trim().toLowerCase()
            const actifsAffiches = q
              ? actifs.filter(
                  (i) =>
                    (i.nom + ' ' + i.prenom).toLowerCase().includes(q) ||
                    (i.prenom + ' ' + i.nom).toLowerCase().includes(q) ||
                    String(i.telephone).replace(/\s/g, '').includes(q.replace(/\s/g, ''))
                )
              : actifs
            const telechargerListe = () => {
              telechargerCsv(
                'caravane-' + nomFichierPropre(c.destination) + '-' + String(c.date_depart).slice(0, 10) + '.csv',
                ['Prénom', 'Nom', 'Téléphone', 'Statut', 'Carte de membre payée', 'Destination', 'Date de départ', 'Heure de départ', 'Lieu de départ', 'Montant à payer (FCFA)'],
                actifs.map((i) => [
                  i.prenom,
                  i.nom,
                  i.telephone,
                  i.statut === 'payé' ? 'Payé' : 'Inscrit (en attente de paiement)',
                  i.a_carte_payee ? (reductionCaravane(c) > 0 ? 'Oui (réduction ' + reductionCaravane(c) + ' FCFA)' : 'Oui') : 'Non',
                  c.destination,
                  formatDate(c.date_depart),
                  formatHeure(c.heure_depart),
                  c.lieu_depart || '',
                  montantDu(c, i) != null ? montantDu(c, i) : ''
                ])
              )
            }
            return (
              <article className="carte carte-caravane" key={c.id}>
                <h3>
                  {c.destination} {c.exemple && <span className="badge badge-exemple">Exemple</span>}
                </h3>
                <div className="bloc-depart">
                  {c.lieu_depart && (
                    <p className="ligne">
                      <span className="etiquette">Lieu de départ :</span> <strong>{c.lieu_depart}</strong>
                    </p>
                  )}
                  <p className="ligne">
                    <span className="etiquette">Date de départ :</span> <strong>{formatDate(c.date_depart)}</strong>
                  </p>
                  <p className="ligne">
                    <span className="etiquette">Heure de départ :</span> <strong>{formatHeure(c.heure_depart)}</strong>
                  </p>
                </div>
                {c.chauffeur ? (
                  <p className="ligne">
                    <span className="etiquette">Chauffeur :</span> {c.chauffeur.prenom} {c.chauffeur.nom} —{' '}
                    <a href={'tel:' + c.chauffeur.telephone.replace(/\s/g, '')}>{c.chauffeur.telephone}</a>
                  </p>
                ) : (
                  <p className="ligne">
                    <span className="etiquette">Chauffeur :</span> pas encore désigné
                  </p>
                )}
                <p className="ligne">
                  <span className="etiquette">Wave du responsable :</span> {c.numero_wave_responsable}
                </p>
                {c.montant_fcfa != null && (
                  <p className="ligne">
                    <span className="etiquette">Montant :</span>{' '}
                    <strong className="montant">{formatMontant(c.montant_fcfa)} par place</strong>
                  </p>
                )}
                <p className="ligne">
                  <span className="etiquette">Réduction carte de membre :</span>{' '}
                  {Number(c.reduction_carte || 0) > 0
                    ? <strong>{formatMontant(c.reduction_carte)} sur cette caravane</strong>
                    : 'aucune sur cette caravane'}
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className="bouton bouton-secondaire bouton-plein"
                    disabled={actionEnCours === 'reduction-' + c.id}
                    onClick={() => basculerReduction(c)}
                  >
                    {Number(c.reduction_carte || 0) > 0
                      ? 'Désactiver la réduction carte sur cette caravane'
                      : 'Activer la réduction carte de 500 FCFA sur cette caravane'}
                  </button>
                </div>
                {c.nombre_places != null && (
                  <p className="ligne">
                    <span className="etiquette">Places :</span>{' '}
                    <strong>{actifs.length} / {c.nombre_places}</strong>
                    {actifs.length >= c.nombre_places ? ' — Caravane complète' : ' — ' + (c.nombre_places - actifs.length) + ' place(s) restante(s)'}
                  </p>
                )}
                <p className="compteurs">
                  <span>
                    <strong>{actifs.length}</strong> inscrit(s)
                  </span>
                  <span>
                    <strong>{payes}</strong> payé(s)
                  </span>
                  <span>
                    <strong>{actifs.length - payes}</strong> en attente de paiement
                  </span>
                </p>

                <div className="actions">
                  <button
                    type="button"
                    className="bouton bouton-secondaire bouton-plein bouton-danger"
                    disabled={actionEnCours === 'supprimer-' + c.id}
                    onClick={() => setCaravaneASupprimer(c)}
                  >
                    Supprimer cette caravane
                  </button>
                </div>

                <h3 style={{ marginTop: 16 }}>Liste des inscrits</h3>
                {actifs.length > 0 && (
                  <>
                    <div className="champ" style={{ marginBottom: 10 }}>
                      <label htmlFor={'caravane-recherche-' + c.id}>Rechercher un inscrit (nom ou téléphone)</label>
                      <input
                        id={'caravane-recherche-' + c.id}
                        type="search"
                        value={recherches[c.id] || ''}
                        onChange={(e) => setRecherches({ ...recherches, [c.id]: e.target.value })}
                        placeholder="Ex : Diop ou 77 000 00 00"
                      />
                      <p className="aide">
                        Tape le nom ou le numéro de la personne qui a payé pour la retrouver tout de suite,
                        sans parcourir toute la liste.
                      </p>
                    </div>
                    <div className="actions">
                      <button type="button" className="bouton bouton-bleu bouton-plein" onClick={telechargerListe}>
                        Télécharger la liste des inscrits (Excel)
                      </button>
                    </div>
                    {q && (
                      <p className="details">
                        {actifsAffiches.length} résultat(s) pour « {recherches[c.id]} » sur {actifs.length} inscrit(s).
                      </p>
                    )}
                  </>
                )}
                {actifs.length === 0 && <p className="vide">Personne n’est inscrit pour le moment.</p>}
                {actifs.length > 0 && actifsAffiches.length === 0 && (
                  <p className="vide">Aucun inscrit trouvé pour cette recherche. Essaie un autre nom ou un autre numéro.</p>
                )}
                {actifsAffiches.map((i) => (
                  <div className="rangee" key={i.id}>
                    <div className="nom">
                      {i.prenom} {i.nom} {badgeStatut(i.statut)}{' '}
                      {i.a_carte_payee && <span className="badge badge-exemple">★ Carte</span>}
                    </div>
                    <div className="details">
                      <a href={'tel:' + String(i.telephone).replace(/\s/g, '')}>{i.telephone}</a>
                      {montantDu(c, i) != null && (
                        <>
                          {' '}— à payer : <strong>{formatMontant(montantDu(c, i))}</strong>
                          {i.a_carte_payee && reductionCaravane(c) > 0
                            ? ' (carte payée, réduction de ' + formatMontant(reductionCaravane(c)) + ')'
                            : ''}
                        </>
                      )}
                    </div>
                    <div className="actions-ligne">
                      {i.statut === 'payé' && (
                        <button
                          type="button"
                          className="bouton-discret"
                          onClick={() => telechargerRecuBureau(c, i)}
                        >
                          Reçu
                        </button>
                      )}
                      {i.statut === 'payé' && (
                        <button
                          type="button"
                          className="bouton-discret"
                          disabled={actionEnCours === i.id + '-attente'}
                          onClick={() => setAConfirmer({ inscription: i, action: 'attente' })}
                        >
                          Remettre en attente
                        </button>
                      )}
                      {i.statut === 'inscrit' && (
                        <button
                          type="button"
                          className="bouton-discret"
                          disabled={actionEnCours === i.id + '-paye'}
                          onClick={() => setAConfirmer({ inscription: i, action: 'paye' })}
                        >
                          Marquer « Payé »
                        </button>
                      )}
                      <button
                        type="button"
                        className="bouton-discret bouton-danger"
                        disabled={actionEnCours === i.id + '-retirer'}
                        onClick={() => setAConfirmer({ inscription: i, action: 'retirer' })}
                      >
                        Retirer de la liste
                      </button>
                    </div>
                  </div>
                ))}
                {desistes.length > 0 && (
                  <p className="details" style={{ color: '#4d5866', fontSize: 15 }}>
                    {desistes.length} désistement(s) :{' '}
                    {desistes.map((i) => i.prenom + ' ' + i.nom).join(', ')}.
                  </p>
                )}
              </article>
            )
          })}
      </div>
    </div>
  )
}
