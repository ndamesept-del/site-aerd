import { useEffect, useState } from 'react'
import { api } from '../api.js'

// Parrainage (bureau) : c'est ici que le bureau attribue un parrain
// à chaque membre. Le bureau choisit les parrains et les filleuls :
// le site ne décide pas qui est ancien ni qui est nouveau, il
// enregistre et affiche juste ce que le bureau a décidé. Un parrain
// peut avoir plusieurs filleuls. Le filleul retrouve ensuite son
// parrain sur la page publique « Mon parrain », avec son nom et son
// numéro. Cet onglet utilise le mot de passe du bureau principal,
// pas de mot de passe séparé.
export default function BureauParrainage() {
  const [membres, setMembres] = useState([])
  const [recherche, setRecherche] = useState('')
  const [charge, setCharge] = useState(true)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')
  const [choix, setChoix] = useState({})
  const [enCours, setEnCours] = useState(null)

  const charger = async () => {
    setCharge(true)
    setErreur('')
    try {
      const data = await api.parrainageListe()
      const liste = data.membres || []
      setMembres(liste)
      const initial = {}
      for (const m of liste) initial[m.id] = m.parrain_telephone || ''
      setChoix(initial)
    } catch (err) {
      setErreur(err.message || 'Impossible de charger le parrainage.')
    } finally {
      setCharge(false)
    }
  }

  useEffect(() => {
    charger()
  }, [])

  // Résumé en haut : combien de filleuls pour chaque parrain.
  const parrains = {}
  for (const m of membres) {
    if (!m.parrain_telephone) continue
    const cle = String(m.parrain_telephone).replace(/\s/g, '')
    if (!parrains[cle]) {
      parrains[cle] = {
        nom: m.parrain_prenom && m.parrain_nom ? m.parrain_prenom + ' ' + m.parrain_nom : 'Parrain inconnu',
        telephone: m.parrain_telephone,
        nombre: 0
      }
    }
    parrains[cle].nombre += 1
  }
  const resumeParrains = Object.values(parrains).sort((a, b) => b.nombre - a.nombre || a.nom.localeCompare(b.nom, 'fr'))
  const sansParrain = membres.filter((m) => !m.parrain_telephone).length
  const avecParrain = membres.length - sansParrain

  const q = recherche.trim().toLowerCase()
  const filtres = q
    ? membres.filter(
        (m) =>
          (m.nom + ' ' + m.prenom).toLowerCase().includes(q) ||
          (m.prenom + ' ' + m.nom).toLowerCase().includes(q) ||
          String(m.telephone).replace(/\s/g, '').includes(q.replace(/\s/g, ''))
      )
    : membres

  const choisir = (id) => (e) => {
    setChoix((avant) => ({ ...avant, [id]: e.target.value }))
  }

  const definir = async (m) => {
    const telephone = choix[m.id] || ''
    if (!telephone) {
      setErreur('Choisis un parrain dans la liste pour ' + m.prenom + ' ' + m.nom + '.')
      return
    }
    setErreur('')
    setMessage('')
    setEnCours(m.id)
    try {
      const data = await api.definirParrain(m.id, telephone)
      setMessage(
        'Parrain défini pour ' +
          m.prenom +
          ' ' +
          m.nom +
          ' : ' +
          data.parrain.prenom +
          ' ' +
          data.parrain.nom +
          '. Il peut maintenant le retrouver sur la page « Mon parrain ».'
      )
      charger()
    } catch (err) {
      setErreur(err.message || 'Une erreur est survenue.')
    } finally {
      setEnCours(null)
    }
  }

  const retirer = async (m) => {
    setErreur('')
    setMessage('')
    setEnCours(m.id)
    try {
      await api.retirerParrain(m.id)
      setMessage('Parrain retiré pour ' + m.prenom + ' ' + m.nom + '.')
      charger()
    } catch (err) {
      setErreur(err.message || 'Une erreur est survenue.')
    } finally {
      setEnCours(null)
    }
  }

  return (
    <div>
      <h3>Parrainage</h3>
      <p>
        Le bureau attribue un parrain à chaque membre. Choisis le parrain dans la liste, puis appuie sur « Définir ».
        Un parrain peut avoir plusieurs filleuls. Le filleul retrouve ensuite son parrain, avec son nom et son
        numéro, sur la page publique « Mon parrain ».
      </p>

      {message && <p className="message-ok">{message}</p>}
      {erreur && <p className="message-erreur">{erreur}</p>}

      <div className="stats">
        <div className="stat">
          <div className="nombre">{membres.length}</div>
          <div className="libelle">membre(s)</div>
        </div>
        <div className="stat">
          <div className="nombre">{avecParrain}</div>
          <div className="libelle">avec un parrain</div>
        </div>
        <div className="stat">
          <div className="nombre">{sansParrain}</div>
          <div className="libelle">sans parrain</div>
        </div>
      </div>

      {resumeParrains.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h3>Filleuls par parrain</h3>
          {resumeParrains.map((p) => (
            <div className="rangee" key={p.telephone}>
              <div className="nom">{p.nom}</div>
              <div className="details">
                <a href={'tel:' + String(p.telephone).replace(/\s/g, '')}>{p.telephone}</a>
              </div>
              <div className="details">
                {p.nombre} filleul{p.nombre > 1 ? 's' : ''}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="champ" style={{ marginTop: 16 }}>
        <label htmlFor="parrainage-recherche">Rechercher un membre</label>
        <input
          id="parrainage-recherche"
          type="search"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Nom ou numéro de téléphone"
        />
      </div>

      {charge && <p className="chargement">Chargement…</p>}

      {!charge && filtres.length === 0 && (
        <p className="vide">Aucun membre trouvé. Ajoute d’abord des membres dans l’onglet « Membres ».</p>
      )}

      {!charge &&
        filtres.map((m) => (
          <div className="rangee" key={m.id}>
            <div className="nom">
              {m.prenom} {m.nom}
            </div>
            <div className="details">
              <a href={'tel:' + String(m.telephone).replace(/\s/g, '')}>{m.telephone}</a>
              {' · '}
              {m.ufr_departement} · {m.niveau}
            </div>
            <div className="details">
              Parrain :{' '}
              {m.parrain_prenom && m.parrain_nom ? (
                <>
                  {m.parrain_prenom} {m.parrain_nom}{' '}
                  {m.parrain_telephone && (
                    <a href={'tel:' + String(m.parrain_telephone).replace(/\s/g, '')}>{m.parrain_telephone}</a>
                  )}
                </>
              ) : (
                'aucun'
              )}
            </div>
            <div className="champ" style={{ marginTop: 10, marginBottom: 0 }}>
              <label htmlFor={'parrain-choix-' + m.id}>Choisir le parrain</label>
              <select id={'parrain-choix-' + m.id} value={choix[m.id] || ''} onChange={choisir(m.id)}>
                <option value="">Choisir un parrain…</option>
                {membres.map((p) => (
                  <option key={p.id} value={p.telephone}>
                    {p.prenom} {p.nom} ({p.telephone})
                  </option>
                ))}
              </select>
            </div>
            <div className="actions-ligne">
              <button
                type="button"
                className="bouton bouton-bleu"
                onClick={() => definir(m)}
                disabled={enCours === m.id}
              >
                {enCours === m.id ? 'Enregistrement…' : 'Définir'}
              </button>
              {m.parrain_telephone && (
                <button
                  type="button"
                  className="bouton-discret bouton-danger"
                  onClick={() => retirer(m)}
                  disabled={enCours === m.id}
                >
                  Retirer
                </button>
              )}
            </div>
          </div>
        ))}
    </div>
  )
}
