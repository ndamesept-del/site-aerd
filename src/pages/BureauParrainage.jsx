import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { tirerAuSort } from '../tirage.js'
import { telechargerCsv } from '../exportCsv.js'

// Parrainage (bureau) : c'est ici que le bureau attribue un parrain
// à chaque nouveau. Règle décidée par Ndame : les filleuls sont les
// membres en L1, les parrains sont les membres en L2, L3, M1 ou M2.
// Le bureau choisit les paires parmi ces deux groupes : le site ne
// choisit pas qui est parrain de qui, il enregistre et affiche juste
// ce que le bureau a décidé, et il refuse un parrain en L1. Un parrain
// peut avoir plusieurs filleuls. Le filleul retrouve ensuite son
// parrain sur la page publique « Mon parrain », avec son nom et son
// numéro. Cet onglet utilise le mot de passe du bureau principal,
// pas de mot de passe séparé.
//
// Tirage au sort (loterie équilibrée, choix de Ndame le 28/11) : le
// bouton « Générer au hasard » mélange les L1 et les parrains L2 et
// plus (Fisher-Yates) puis distribue en tourniquet, chaque parrain
// reçoit presque le même nombre de filleuls. On montre le résultat
// avant d'enregistrer, et le bureau peut régénérer ou annuler.
export default function BureauParrainage() {
  const [membres, setMembres] = useState([])
  const [recherche, setRecherche] = useState('')
  const [charge, setCharge] = useState(true)
  const [erreur, setErreur] = useState('')
  const [message, setMessage] = useState('')
  const [choix, setChoix] = useState({})
  const [enCours, setEnCours] = useState(null)
  const [toutRegenerer, setToutRegenerer] = useState(false)
  const [apercu, setApercu] = useState(null)
  const [generationEnCours, setGenerationEnCours] = useState(false)
  // Filleuls par parrain : quels parrains sont dépliés (clé = téléphone).
  const [parrainsOuverts, setParrainsOuverts] = useState({})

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
        nombre: 0,
        filleuls: []
      }
    }
    parrains[cle].nombre += 1
    parrains[cle].filleuls.push(m)
  }
  for (const p of Object.values(parrains)) {
    p.filleuls.sort((a, b) => (a.nom + ' ' + a.prenom).localeCompare(b.nom + ' ' + b.prenom, 'fr'))
  }
  const resumeParrains = Object.values(parrains).sort((a, b) => b.nombre - a.nombre || a.nom.localeCompare(b.nom, 'fr'))
  // Les filleuls sont les nouveaux en L1 ; les parrains sont en L2 et plus.
  const nouveaux = membres.filter((m) => m.niveau === 'L1')
  const sansParrain = nouveaux.filter((m) => !m.parrain_telephone).length
  const avecParrain = nouveaux.length - sansParrain

  const q = recherche.trim().toLowerCase()
  const filtres = q
    ? nouveaux.filter(
        (m) =>
          (m.nom + ' ' + m.prenom).toLowerCase().includes(q) ||
          (m.prenom + ' ' + m.nom).toLowerCase().includes(q) ||
          String(m.telephone).replace(/\s/g, '').includes(q.replace(/\s/g, ''))
      )
    : nouveaux

  // Aperçu du tirage, groupé par parrain, pour que le bureau voie le
  // résultat avant de confirmer.
  const apercuParParrain = {}
  if (apercu) {
    for (const paire of apercu) {
      const telPropre = String(paire.parrain_telephone).replace(/\s/g, '')
      const parrain = membres.find((m) => String(m.telephone).replace(/\s/g, '') === telPropre)
      const filleul = membres.find((m) => m.id === paire.filleul_id)
      if (!apercuParParrain[telPropre]) {
        apercuParParrain[telPropre] = {
          nom: parrain ? parrain.prenom + ' ' + parrain.nom : 'Parrain inconnu',
          telephone: paire.parrain_telephone,
          filleuls: []
        }
      }
      apercuParParrain[telPropre].filleuls.push(
        filleul ? filleul.prenom + ' ' + filleul.nom : 'Filleul inconnu'
      )
    }
  }
  const groupesApercu = Object.values(apercuParParrain).sort(
    (a, b) => b.filleuls.length - a.filleuls.length || a.nom.localeCompare(b.nom, 'fr')
  )

  // Télécharger tout le parrainage déjà fait en fichier Excel (CSV) :
  // une ligne par nouveau (L1), avec son parrain et les téléphones.
  const telechargerParrainage = () => {
    const lignes = [...nouveaux]
      .sort((a, b) => (a.nom + ' ' + a.prenom).localeCompare(b.nom + ' ' + b.prenom, 'fr'))
      .map((m) => [
        m.prenom,
        m.nom,
        m.telephone,
        m.sexe || '',
        m.ufr_departement || '',
        m.niveau || '',
        m.parrain_prenom && m.parrain_nom ? m.parrain_prenom + ' ' + m.parrain_nom : '',
        m.parrain_telephone || ''
      ])
    telechargerCsv(
      'parrainage-aerd.csv',
      ['Prénom du filleul', 'Nom du filleul', 'Téléphone du filleul', 'Sexe', 'UFR / Département', 'Niveau', 'Parrain / Marraine', 'Téléphone du parrain / de la marraine'],
      lignes
    )
  }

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

  // Tirage au sort (loterie équilibrée) : on mélange les nouveaux
  // (L1) et les parrains (L2 et plus), puis on distribue en
  // tourniquet. Par défaut, on ne tire que les L1 sans parrain ;
  // avec « Tout régénérer », on retire tout le monde. Rien n'est
  // enregistré tant que le bureau ne confirme pas l'aperçu.
  const generer = () => {
    setErreur('')
    setMessage('')
    const parrainsPossibles = membres.filter((m) => ['L2', 'L3', 'M1', 'M2'].includes(m.niveau))
    if (parrainsPossibles.length === 0) {
      setErreur('Aucun parrain possible : il faut des membres en L2, L3, M1 ou M2.')
      return
    }
    const aTirer = toutRegenerer ? nouveaux : nouveaux.filter((m) => !m.parrain_telephone)
    if (aTirer.length === 0) {
      setErreur(
        toutRegenerer
          ? 'Aucun nouveau (L1) à tirer.'
          : 'Tous les nouveaux (L1) ont déjà un parrain. Coche « Tout régénérer » pour retirer tout le monde.'
      )
      return
    }
    try {
      setApercu(tirerAuSort(aTirer, parrainsPossibles))
    } catch (err) {
      setErreur(err.message || 'Une erreur est survenue.')
    }
  }

  const confirmerTirage = async () => {
    if (!apercu || apercu.length === 0) return
    setErreur('')
    setMessage('')
    setGenerationEnCours(true)
    try {
      const data = await api.genererParrainage(apercu)
      setMessage((data.paires || []).length + ' parrainage(s) enregistré(s) par le tirage au sort.')
      setApercu(null)
      charger()
    } catch (err) {
      setErreur(err.message || 'Une erreur est survenue.')
    } finally {
      setGenerationEnCours(false)
    }
  }

  return (
    <div>
      <h3>Parrainage</h3>
      <p>
        Le bureau attribue un parrain à chaque nouveau (L1). Seuls les membres en L2, L3, M1 ou M2 peuvent être
        parrains. Choisis le parrain dans la liste, puis appuie sur « Définir ». Un parrain peut avoir plusieurs
        filleuls. Tu peux aussi tirer les paires au hasard avec le bouton « Générer au hasard » plus bas : le site
        montre le résultat avant d'enregistrer. Le filleul retrouve ensuite son parrain, avec son nom et son numéro,
        sur la page publique « Mon parrain ».
      </p>

      {message && <p className="message-ok">{message}</p>}
      {erreur && <p className="message-erreur">{erreur}</p>}

      <div className="stats">
        <div className="stat">
          <div className="nombre">{nouveaux.length}</div>
          <div className="libelle">nouveau(x) (L1)</div>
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

      {nouveaux.length > 0 && (
        <div className="actions" style={{ marginTop: 16 }}>
          <button type="button" className="bouton bouton-bleu bouton-plein" onClick={telechargerParrainage}>
            Télécharger le parrainage (Excel)
          </button>
        </div>
      )}

      {resumeParrains.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h3>Filleuls par parrain</h3>
          {resumeParrains.map((p) => {
            const cle = String(p.telephone).replace(/\s/g, '')
            const ouvert = !!parrainsOuverts[cle]
            return (
              <div className="rangee" key={p.telephone}>
                <div className="nom">{p.nom}</div>
                <div className="details">
                  <a href={'tel:' + cle}>{p.telephone}</a>
                </div>
                <div className="details">
                  {p.nombre} filleul{p.nombre > 1 ? 's' : ''}
                </div>
                <div className="actions-ligne">
                  <button
                    type="button"
                    className="bouton-discret"
                    aria-expanded={ouvert}
                    onClick={() =>
                      setParrainsOuverts((avant) => ({ ...avant, [cle]: !avant[cle] }))
                    }
                  >
                    {ouvert ? 'Masquer ses filleuls' : 'Voir ses filleuls'}
                  </button>
                </div>
                {ouvert &&
                  p.filleuls.map((f) => (
                    <div className="details" key={f.id} style={{ marginLeft: 16, marginTop: 4 }}>
                      • <strong>{f.prenom} {f.nom}</strong>{' '}
                      <a href={'tel:' + String(f.telephone).replace(/\s/g, '')}>{f.telephone}</a>
                      {f.niveau ? ' · ' + f.niveau : ''}
                      {f.ufr_departement ? ' · ' + f.ufr_departement : ''}
                    </div>
                  ))}
              </div>
            )
          })}
        </div>
      )}

      <div style={{ marginTop: 20 }}>
        <h3>Tirage au sort (loterie)</h3>
        <p>
          Le site tire les paires au hasard, de façon équilibrée : chaque parrain reçoit presque le même nombre de
          filleuls. Par défaut, le tirage ne concerne que les nouveaux (L1) sans parrain. Regarde le résultat avant
          de confirmer : rien n'est enregistré tant que tu n'appuies pas sur « Confirmer ».
        </p>
        <div className="champ" style={{ marginBottom: 10 }}>
          <label
            style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-start' }}
          >
            <input
              type="checkbox"
              checked={toutRegenerer}
              onChange={(e) => setToutRegenerer(e.target.checked)}
              style={{ width: 'auto', minHeight: 'auto', margin: 0, padding: 0 }}
            />
            Tout régénérer (remplacer aussi les parrains déjà attribués)
          </label>
        </div>
        <div className="actions-ligne">
          <button type="button" className="bouton bouton-bleu" onClick={generer}>
            Générer au hasard
          </button>
        </div>
      </div>

      {apercu && (
        <div style={{ marginTop: 20 }}>
          <h3>
            Résultat du tirage ({apercu.length} paire{apercu.length > 1 ? 's' : ''})
          </h3>
          {groupesApercu.map((g) => (
            <div className="rangee" key={g.telephone}>
              <div className="nom">{g.nom}</div>
              <div className="details">
                {g.filleuls.length} filleul{g.filleuls.length > 1 ? 's' : ''} : {g.filleuls.join(', ')}
              </div>
            </div>
          ))}
          <div className="actions-ligne" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="bouton bouton-bleu"
              onClick={confirmerTirage}
              disabled={generationEnCours}
            >
              {generationEnCours ? 'Enregistrement…' : 'Confirmer et enregistrer'}
            </button>
            <button type="button" className="bouton-discret" onClick={generer}>
              Régénérer
            </button>
            <button type="button" className="bouton-discret bouton-danger" onClick={() => setApercu(null)}>
              Annuler
            </button>
          </div>
        </div>
      )}

      <div className="champ" style={{ marginTop: 16 }}>
        <label htmlFor="parrainage-recherche">Rechercher un nouveau (L1)</label>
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
        <p className="vide">
          {membres.length === 0
            ? 'Aucun membre pour le moment. Ajoute d’abord des membres dans l’onglet « Membres ».'
            : 'Aucun nouveau (L1) trouvé. Essaie un autre nom.'}
        </p>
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
              <label htmlFor={'parrain-choix-' + m.id}>Choisir le parrain (L2 et plus)</label>
              <select id={'parrain-choix-' + m.id} value={choix[m.id] || ''} onChange={choisir(m.id)}>
                <option value="">Choisir un parrain…</option>
                {membres
                  .filter((p) => ['L2', 'L3', 'M1', 'M2'].includes(p.niveau))
                  .map((p) => (
                    <option key={p.id} value={p.telephone}>
                      {p.prenom} {p.nom} ({p.niveau} · {p.telephone})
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
