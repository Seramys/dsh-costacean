/**
 * Whale preferences: a module-level object plus a minimal subscription.
 *
 * The settings page writes through {@link setWhaleEnabled}; the dock subscribes
 * with {@link subscribeWhalePrefs} so an already-mounted pet appears or
 * disappears the moment the switch flips. No state library, no host service —
 * the plugin must also work on hosts that expose neither. Preferences persist
 * in `localStorage` as one small JSON object (`dsh-costacean.whale`).
 */
import { readStoredJson, writeStored } from '../storage.ts'

const PREFS_KEY = 'dsh-costacean.whale'
export interface WhalePrefs {
  /** Whether the input-dock pet renders at all. Default on. */
  enabled: boolean
  /**
   * Motion strength. `full` runs every reaction, `subtle` keeps only the CSS
   * breathing (no frame loop, no spray/blink/swim), `off` behaves exactly like
   * `prefers-reduced-motion: reduce`.
   */
  motion: MotionLevel
  /** Body colour; see {@link WHALE_SKINS}. */
  skin: WhaleSkin
  /** Whether the idle action ring plays on its own. */
  auto: boolean
  /** Every pet in the pond; never empty. */
  pets: PondPet[]
  /** Whether an action plays on every pet or only the selected one. */
  actionScope: ActionScope
}

/** One pet in the home pond. */
export interface PondPet {
  /** Stable id; survives reloads so positions and skins stick. */
  id: string
  skin: WhaleSkin
  /** Position inside the pond, 0–1 of its width and height. */
  x: number
  y: number
}

/** Which pets an action plays on. */
export type ActionScope = 'all' | 'selected'

/** The id the migration gives the single pet an older install had. */
export const DEFAULT_PET_ID = 'pet-default'

/** Positions stay inside this margin so a pet never sits on an edge. */
const PET_MIN = 0.02
const PET_MAX = 0.98

/**
 * Where the first pet sits: the composer card's top-right corner, which is
 * where the dock's pet lived before the pond. `y` is the pond's bottom edge.
 */
export const DEFAULT_PET_X = 0.98
export const DEFAULT_PET_Y = 0.98

/** The pond default an earlier build shipped; stored pets on it are moved. */
const LEGACY_DEFAULT = { x: 0.92, y: 0.5 } as const

/** Clamp one coordinate into the pond's usable range. */
function clampCoord(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.min(PET_MAX, Math.max(PET_MIN, value))
}

/** Motion strengths the appearance settings offer. */
export type MotionLevel = 'full' | 'subtle' | 'off'

/**
 * The pet's own body colour. Skins are cosmetic: the budget states (`warn`,
 * `over`) always paint over them, so a warning can never hide behind a
 * favourite look.
 */
export const WHALE_SKINS = ['ink', 'tide', 'coral', 'mint', 'amber', 'violet'] as const

/** One skin id. */
export type WhaleSkin = (typeof WHALE_SKINS)[number]

/**
 * The body colour per skin. The dock and the card both write it to
 * `--whale-skin`, and the stylesheet's `.ink` rule paints from it; the dark
 * theme swaps `ink` for the light ink so the pet stays visible.
 */
export const WHALE_SKIN_COLORS: Readonly<Record<WhaleSkin, string>> = {
  // An explicit colour, not `currentColor`: the dock sits on the composer
  // (accent blue) while the card inherits the panel ink, so leaving `ink`
  // implicit painted the same skin two different colours.
  ink: '#17181c',
  tide: '#2f6f8f',
  coral: '#d9645a',
  mint: '#3f9d7a',
  amber: '#c9822b',
  violet: '#7c5cf5',
}

/** Read the stored prefs; each field is validated independently. */
function readPrefs(): WhalePrefs {
  const raw = readStoredJson(PREFS_KEY)
  const record = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {}
  const motion = record.motion
  const skin = WHALE_SKINS.includes(record.skin as WhaleSkin) ? record.skin as WhaleSkin : 'ink'
  return {
    enabled: record.enabled !== false,
    motion: motion === 'subtle' || motion === 'off' ? motion : 'full',
    skin,
    auto: record.auto !== false,
    // An install from before the pond has no `pets`: the one pet it had keeps
    // its skin, at the dock's old spot (top right of the composer).
    pets: readPets(record.pets, skin),
    actionScope: record.actionScope === 'selected' ? 'selected' : 'all',
  }
}

/** Validate a stored pet list; a missing or fully invalid list yields one pet. */
function readPets(raw: unknown, fallbackSkin: WhaleSkin): PondPet[] {
  if (!Array.isArray(raw)) {
    return [{ id: DEFAULT_PET_ID, skin: fallbackSkin, x: DEFAULT_PET_X, y: DEFAULT_PET_Y }]
  }
  const seen = new Set<string>()
  const pets: PondPet[] = []
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const value = entry as Record<string, unknown>
    if (typeof value.id !== 'string' || value.id === '' || seen.has(value.id)) continue
    if (!WHALE_SKINS.includes(value.skin as WhaleSkin)) continue
    // Coordinates are clamped, never a reason to drop a pet: JSON turns a NaN
    // into `null`, and a pet with a broken position is still a pet.
    const x = typeof value.x === 'number' ? value.x : Number.NaN
    const y = typeof value.y === 'number' ? value.y : Number.NaN
    seen.add(value.id)
    // A pet still sitting on the old shipped default was never placed by the
    // user; move it to the composer corner rather than leaving it mid-air.
    const onLegacyDefault = Math.abs(x - LEGACY_DEFAULT.x) < 0.001 && Math.abs(y - LEGACY_DEFAULT.y) < 0.001
    pets.push({
      id: value.id,
      skin: value.skin as WhaleSkin,
      x: onLegacyDefault ? DEFAULT_PET_X : clampCoord(x),
      y: onLegacyDefault ? DEFAULT_PET_Y : clampCoord(y),
    })
  }
  return pets.length === 0 ? [{ id: DEFAULT_PET_ID, skin: fallbackSkin, x: DEFAULT_PET_X, y: DEFAULT_PET_Y }] : pets
}

export const whalePrefs: WhalePrefs = readPrefs()

const listeners = new Set<(prefs: WhalePrefs) => void>()

/** Mirror the live object after every change. */
function persist(): void {
  writeStored(PREFS_KEY, JSON.stringify(whalePrefs))
}

/**
 * Turn the dock on or off and notify every subscriber.
 * @param enabled - the new preference.
 */
export function setWhaleEnabled(enabled: boolean): void {
  if (whalePrefs.enabled === enabled) return
  whalePrefs.enabled = enabled
  persist()
  for (const listener of listeners) listener(whalePrefs)
}

/**
 * Set the motion strength and notify every subscriber.
 * @param motion - `full`, `subtle` or `off`; unknown values are ignored.
 */
export function setWhaleMotion(motion: MotionLevel): void {
  if (motion !== 'full' && motion !== 'subtle' && motion !== 'off') return
  if (whalePrefs.motion === motion) return
  whalePrefs.motion = motion
  persist()
  for (const listener of listeners) listener(whalePrefs)
}

/**
 * Set the pet's body colour and notify every subscriber.
 * @param skin - a known skin id; unknown values are ignored.
 */
export function setWhaleSkin(skin: WhaleSkin): void {
  if (!WHALE_SKINS.includes(skin) || whalePrefs.skin === skin) return
  whalePrefs.skin = skin
  persist()
  for (const listener of listeners) listener(whalePrefs)
}

/**
 * Turn the idle action ring on or off and notify every subscriber.
 * @param auto - the new preference.
 */
export function setWhaleAuto(auto: boolean): void {
  if (whalePrefs.auto === auto) return
  whalePrefs.auto = auto
  persist()
  for (const listener of listeners) listener(whalePrefs)
}

/** A new pet id: unique per call without needing a crypto API. */
function newPetId(): string {
  return `pet-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

/**
 * Add a pet near the middle of the pond and notify every subscriber.
 * @returns the new pet, already in `whalePrefs.pets`.
 */
export function addPet(): PondPet {
  const pet: PondPet = {
    id: newPetId(),
    skin: WHALE_SKINS[whalePrefs.pets.length % WHALE_SKINS.length]!,
    // A small spread so pets added in a row do not stack exactly.
    x: clampCoord(0.5 + (Math.random() - 0.5) * 0.3),
    y: clampCoord(0.5 + (Math.random() - 0.5) * 0.3),
  }
  whalePrefs.pets = [...whalePrefs.pets, pet]
  persist()
  for (const listener of listeners) listener(whalePrefs)
  return pet
}

/**
 * Copy one pet, placing the copy a little below-right so it is visible.
 * @param id - the pet to copy.
 * @returns the new pet, or `undefined` when the id is unknown.
 */
export function duplicatePet(id: string): PondPet | undefined {
  const source = whalePrefs.pets.find(pet => pet.id === id)
  if (source === undefined) return undefined
  // A badge wall: each paste steps left and up, and wraps to a new row at the
  // right edge. Stepping away from the edge keeps consecutive copies distinct
  // instead of piling them on the same point.
  const stepX = 0.06
  const stepY = 0.09
  const leftOfEdge = source.x - stepX
  const nextX = leftOfEdge < PET_MIN ? PET_MAX : leftOfEdge
  const upFromRow = source.y - stepY
  const nextY = upFromRow < PET_MIN ? PET_MAX : upFromRow
  const pet: PondPet = {
    id: newPetId(),
    skin: source.skin,
    x: clampCoord(nextX),
    y: clampCoord(nextY),
  }
  whalePrefs.pets = [...whalePrefs.pets, pet]
  persist()
  for (const listener of listeners) listener(whalePrefs)
  return pet
}

/**
 * Remove one pet. The pond always keeps at least one.
 * @param id - the pet to remove.
 */
export function removePet(id: string): void {
  if (whalePrefs.pets.length <= 1) return
  const next = whalePrefs.pets.filter(pet => pet.id !== id)
  if (next.length === whalePrefs.pets.length) return
  whalePrefs.pets = next
  persist()
  for (const listener of listeners) listener(whalePrefs)
}

/**
 * Recolour one pet, leaving the others untouched.
 * @param id - the pet to change.
 * @param skin - a known skin id.
 */
export function selectPetSkin(id: string, skin: WhaleSkin): void {
  if (!WHALE_SKINS.includes(skin)) return
  let changed = false
  whalePrefs.pets = whalePrefs.pets.map((pet) => {
    if (pet.id !== id || pet.skin === skin) return pet
    changed = true
    return { ...pet, skin }
  })
  if (!changed) return
  persist()
  for (const listener of listeners) listener(whalePrefs)
}

/**
 * Move one pet to a pond position, clamped into the usable range.
 * @param id - the pet to move.
 * @param x - 0–1 across the pond.
 * @param y - 0–1 down the pond.
 */
export function movePet(id: string, x: number, y: number): void {
  let changed = false
  const nextX = clampCoord(x)
  const nextY = clampCoord(y)
  whalePrefs.pets = whalePrefs.pets.map((pet) => {
    if (pet.id !== id) return pet
    if (pet.x === nextX && pet.y === nextY) return pet
    changed = true
    return { ...pet, x: nextX, y: nextY }
  })
  if (!changed) return
  persist()
  for (const listener of listeners) listener(whalePrefs)
}

/**
 * Choose whether actions play on every pet or the selected one.
 * @param scope - `all` or `selected`.
 */
export function setActionScope(scope: ActionScope): void {
  if (scope !== 'all' && scope !== 'selected') return
  if (whalePrefs.actionScope === scope) return
  whalePrefs.actionScope = scope
  persist()
  for (const listener of listeners) listener(whalePrefs)
}

/**
 * Subscribe to preference changes.
 * @param listener - called with the live prefs object after every change.
 * @returns the unsubscribe function.
 */
export function subscribeWhalePrefs(listener: (prefs: WhalePrefs) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
