import { useEffect, useState } from 'react'
import { FORMULAIRE_INSCRIPTION } from '../data.js'
import { api } from '../api.js'

// Mon parrain (public).
//
// Le filleul tape son prénom et son nom, comme sur la page
// « Ma carte de membre », et le site lui donne son parrain : nom et
// numéro de téléphone, pour pouvoir le contacter. Si plusieurs
// membres ont le même nom, on les propose tous et la personne
// choisit le sien. Si aucun parrain n'est encore attribué, on le
// dit clairement : c'est le bureau qui attribue les parrains.
//
// Le bureau peut aussi envoyer le lien direct au filleul par
// WhatsApp, par exemple /mon-parrain?prenom=Awa&nom=Diallo : en
// cliquant dessus, il voit son parrain tout de suite, sans rien taper.
export default function MonParrain() {
  const [prenom, setPrenom] = useState('')
  const [nom, setNom] = useState('')
  const [recherche, setRecherche] = useState(false)
  const [erreur, setErreur] = useState('')
  const [candidats, setCandidats] = useState(null)
  const [membre, setMembre] = useState(null)

  // Si on arrive avec le nom dans l'adresse (lien envoyé par le
  // bureau), la recherche se lance toute seule, sans rien taper.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const p = (params.get('prenom') || '').trim()
    const n = (params.get('nom') || '').trim()
    if (p.length >= 2 && n.length >= 2) {
      setPrenom(p)
      setNom(n)
      rechercher(p, n)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const chercher = (e) => {
    e.preventDefault()
    rechercher(prenom, nom)
  }

  const rechercher = async (p, n) => {
    setErreur('')
    setCandidats(null)
    setMembre(null)
    setRecherche(true)
    try {
      const data = await api.monParrain({ prenom: p, nom: n })
      const trouves = data.membres || []
      if (trouves.length === 0) {
        setErreur(
          'Aucun membre trouvé avec ce nom. Vérifie l’orthographe de ton prénom et de ton nom, ou inscris-toi d’abord à l’amicale.'
        )
      } else if (trouves.length === 1) {
        setMembre(trouves[0])
      } else {
        setCandidats(trouves)
      }
    } catch (err) {
      setErreur(err.message || 'Une erreur est survenue.')
    } finally {
      setRecherche(false)
    }
  }

  const recommencer = () => {
    setMembre(null)
    setCandidats(null)
    setPrenom('')
    setNom('')
    setErreur('')
  }

  return (
    <div className="conteneur">
      <section className="section">
        <h2>Mon parrain</h2>
        <p>
          Ton parrain est un ancien de l’amicale, choisi par le bureau pour t’accompagner. Tape ton prénom et ton
          nom, et le site te donne son nom et son numéro, pour pouvoir le contacter.
        </p>

        {!membre && !candidats && (
          <form className="formulaire" onSubmit={chercher}>
            {erreur && <p className="message-erreur">{erreur}</p>}
            <div className="grille-champs">
              <div className="champ">
                <label htmlFor="parrain-prenom">Ton prénom</label>
                <input
                  id="parrain-prenom"
                  type="text"
                  value={prenom}
                  onChange={(e) => setPrenom(e.target.value)}
                  autoComplete="given-name"
                  placeholder="Ex : Abdou Ndame"
                  required
                />
              </div>
              <div className="champ">
                <label htmlFor="parrain-nom">Ton nom</label>
                <input
                  id="parrain-nom"
                  type="text"
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  autoComplete="family-name"
                  placeholder="Ex : Thiam"
                  required
                />
              </div>
            </div>
            <p className="aide">C’est le nom que tu as donné à ton inscription à l’amicale.</p>
            <div className="actions">
              <button type="submit" className="bouton bouton-plein" disabled={recherche}>
                {recherche ? 'Recherche…' : 'Trouver mon parrain'}
              </button>
            </div>
            {erreur && (
              <p className="aide">
                Pas encore membre ?{' '}
                <a href={FORMULAIRE_INSCRIPTION} target="_blank" rel="noreferrer">
                  Remplis le formulaire d’inscription à l’amicale
                </a>{' '}
                : le bureau t’ajoute ensuite à la liste des membres.
              </p>
            )}
          </form>
        )}

        {candidats && (
          <div>
            <p className="message-ok">Plusieurs membres ont ce nom. Choisis le tien :</p>
            {candidats.map((c) => (
              <div className="rangee" key={c.id}>
                <div className="nom">
                  {c.prenom} {c.nom}
                </div>
                <div className="details">
                  {c.ufr_departement} · {c.niveau}
                </div>
                <div className="actions-ligne">
                  <button type="button" className="bouton bouton-bleu" onClick={() => setMembre(c)}>
                    C’est moi
                  </button>
                </div>
              </div>
            ))}
            <div className="actions" style={{ marginTop: 14 }}>
              <button type="button" className="bouton bouton-secondaire bouton-plein" onClick={recommencer}>
                Chercher un autre nom
              </button>
            </div>
          </div>
        )}

        {membre && (
          <div>
            <p className="message-ok">
              Bonjour {membre.prenom} {membre.nom}.
            </p>
            {membre.parrain ? (
              <div className="encart-wave">
                <div>{membre.parrain.sexe === 'Féminin' ? 'Ta marraine est :' : 'Ton parrain est :'}</div>
                <div style={{ fontWeight: 700, fontSize: 18.5, color: 'var(--bleu-fonce)' }}>
                  {membre.parrain.prenom} {membre.parrain.nom}
                </div>
                <div className="numero">
                  <a href={'tel:' + String(membre.parrain.telephone).replace(/\s/g, '')}>
                    {membre.parrain.telephone}
                  </a>
                </div>
                <div>{membre.parrain.sexe === 'Féminin' ? 'Appelle-la ou envoie-lui un message, elle est là pour t’aider.' : 'Appelle-le ou envoie-lui un message, il est là pour t’aider.'}</div>
              </div>
            ) : (
              <div className="encart-wave">
                <div>Pas encore de parrain attribué. Le bureau va t’en attribuer un.</div>
              </div>
            )}
            <div className="actions" style={{ marginTop: 14 }}>
              <button type="button" className="bouton bouton-secondaire bouton-plein" onClick={recommencer}>
                Chercher un autre nom
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
