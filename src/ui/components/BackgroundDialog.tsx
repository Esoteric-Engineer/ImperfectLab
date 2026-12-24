import { useEffect, useMemo, useState } from 'react'
import { type PanelLayers, tintPanel } from '../../core/build/selectpanel'
import { engine } from '../engine'
import { store } from '../store'
import { ColorButton, ImageView, Modal, Note } from './common'

const FIRST = '#A81C1C'

export function BackgroundDialog({ onClose }: { onClose: () => void }) {
  const c = store.character
  const [on, setOn] = useState(c.ui.background !== null)
  const [color, setColor] = useState(c.ui.background ?? FIRST)
  const [layers, setLayers] = useState<PanelLayers | null>(null)

  useEffect(() => {
    let live = true
    const files = new Map([...c.files].filter(([name]) => name.startsWith('ui/select_')))
    engine.call<PanelLayers>('selectPanel', [{ ...c, glb: null, files }]).then((l) => live && setLayers(l), (e) => {
      if (!live) return
      store.fail(e)
      onClose()
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the character can't change while the dialog is open
  }, [])

  const image = useMemo(() => layers && tintPanel(layers, on ? parseInt(color.slice(1), 16) : null), [layers, on, color])

  return (
    <Modal title="Select-screen background color" onClose={onClose} wide>
      <Note>The panel behind the character's REST portrait, while the cursor is on their tile. Costume 2 keeps the color the game gives every alternate costume.</Note>
      <div className="placement">
        <div className="background-preview">{image ? <ImageView image={image} checker={false} /> : <p>Loading the background...</p>}</div>
        <div className="form">
          <label className="check wide"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Set the background color</label>
          <div className="wide"><ColorButton color={color} disabled={!on} onChange={setColor} /></div>
          {!on && <div className="wide"><Note>The game's own teal is used for the first two characters in a patch. The third gets gray and later ones dark green.</Note></div>}
        </div>
      </div>
      <div className="row">
        <span className="spacer" />
        <button onClick={() => {
          const next = on ? color : null
          if (next !== c.ui.background) {
            c.ui.background = next
            store.touch('character')
          }
          onClose()
        }}>OK</button>
        <button onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}
