/**
 * The composer's optical edge.
 *
 * DSH's composer is a single `conversation.composer.bar` slot owned by the
 * host, so this plugin cannot restyle the card from the inside. What it can do
 * is put a sibling layer immediately behind the bar: the bar's parent already
 * stacks the input dock, the bar, and the stats band, so a zero-height
 * absolutely-positioned layer just above the bar paints a hairline of light
 * along the card's top edge.
 *
 * The layer is pointer-transparent and aria-hidden; it carries the accent
 * tone, so the settings page recolours the composer's edge with everything
 * else. It renders only when the home or a session has a composer — the slot
 * itself is session-scoped, so that is the host's call.
 */
import { useAccentTone } from '../hooks.ts'
import '../whale/composer-decor.css'

/** A single hairline of accent light, riding the composer's top edge. */
export function ComposerGlow() {
  const accent = useAccentTone()
  return (
    <div className="dshCostComposerGlow" data-accent={accent} aria-hidden="true">
      <span className="dshCostComposerGlow-line" />
      <span className="dshCostComposerGlow-bloom" />
    </div>
  )
}