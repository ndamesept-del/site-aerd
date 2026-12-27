import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { genererImageRecu, telechargerRecu } from '../recu.js'

// Page publique du reçu caravane, ouverte depuis le lien WhatsApp
// envoyé par le bureau : /mon-recu?code=...
// Le code du lien est vérifié côté serveur, avec le statut « payé ».
// Dès que le reçu est chargé, le téléchargement de l'image démarre
// tout seul ; le bouton reste là si le téléphone bloque le départ
// automatique.
export default function MonRecu() {
  const [etat, setEtat] = useState('chargement') // chargement | ok | erreur
  const [message, setMessage] = useState('')
  const [recu, setRecu] = useState(null)
  const [image, setImage] = useState('')
  const telecharge = useRef(false)

  useEffect(() => {
    let actif = true
    const code = new URLSearchParams(window.location.search).get('code') || ''
    if (!code) {
      setEtat('erreur')
      setMessage('Ce lien de reçu est incomplet. Demande au bureau de te le renvoyer par WhatsApp.')
      return
    }
    api
      .monRecu(code)
      .then(async (data) => {
        if (!actif) return
        setRecu(data.recu)
        const url = await genererImageRecu(data.recu)
        if (!actif) return
        setImage(url)
        setEtat('ok')
        if (!telecharge.current) {
          telecharge.current = true
          telechargerRecu(data.recu).catch(() => {})
        }
      })
      .catch((err) => {
        if (!actif) return
        setEtat('erreur')
        setMessage(
          err.message ||
            'Reçu introuvable. Vérifie le lien reçu par WhatsApp, ou contacte le bureau.'
        )
      })
    return () => {
      actif = false
    }
  }, [])

  return (
    <div className="conteneur section">
      <h2>Mon reçu de caravane</h2>
      {etat === 'chargement' && <p className="chargement">Chargement de ton reçu…</p>}
      {etat === 'erreur' && (
        <div className="carte">
          <p className="message-erreur">{message}</p>
          <p>
            Si tu as bien payé ta place, contacte le bureau de l’amicale : il pourra te renvoyer
            ton lien de reçu par WhatsApp.
          </p>
        </div>
      )}
      {etat === 'ok' && recu && (
        <div className="carte">
          <p className="message-ok">
            Paiement confirmé, {recu.prenom} {recu.nom}. Ton reçu se télécharge tout seul. Si rien
            ne se passe sur ton téléphone, touche le bouton ci-dessous.
          </p>
          {image && (
            <p className="recu-apercu">
              <img src={image} alt={'Reçu de paiement caravane de ' + recu.prenom + ' ' + recu.nom} />
            </p>
          )}
          <div className="actions">
            <button type="button" className="bouton bouton-plein" onClick={() => telechargerRecu(recu)}>
              Télécharger mon reçu (image)
            </button>
          </div>
          <p className="aide">
            Garde ce reçu sur ton téléphone. Le jour du départ, c’est la liste du bureau qui fait
            foi : arrive à l’heure au lieu de départ indiqué sur le reçu.
          </p>
        </div>
      )}
    </div>
  )
}
