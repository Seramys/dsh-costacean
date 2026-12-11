/**
 * Stroke icons for the dock rail and the search field.
 *
 * Prism's rail draws one 17px stroke glyph per tab (`ic(id, 17)` in its
 * `dock-shell.js`); these are drawn in the same register: 24-unit viewBox,
 * `stroke: currentColor`, 1.8 stroke width, round joins, no fills.
 */
export type RailIconName =
  | 'workspace'
  | 'preset'
  | 'model'
  | 'tool'
  | 'source'
  | 'search'
  | 'refresh'

const PATHS: Readonly<Record<RailIconName, readonly string[]>> = {
  // Folder
  workspace: ['M3 7.5A2.5 2.5 0 0 1 5.5 5h3l1.8 1.8h8.2A2.5 2.5 0 0 1 21 9.3v7.2a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z'],
  // Stacked layers
  preset: ['M12 3 3.5 7.5 12 12l8.5-4.5z', 'M3.5 12 12 16.5 20.5 12', 'M3.5 16.5 12 21l8.5-4.5'],
  // Spark / model
  model: ['M12 3v3.2', 'M12 17.8V21', 'M3 12h3.2', 'M17.8 12H21', 'M6.4 6.4 8.6 8.6', 'M15.4 15.4l2.2 2.2', 'M6.4 17.6 8.6 15.4', 'M15.4 8.6l2.2-2.2'],
  // Wrench
  tool: ['M14.6 6.2a4.2 4.2 0 0 0 5.2 5.2l-8.6 8.6a2.6 2.6 0 0 1-3.7-3.7z', 'M14.6 6.2 17.8 3'],
  // Database
  source: ['M4 6.5c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z', 'M4 6.5v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5', 'M4 11.5v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5'],
  // Magnifier
  search: ['M10.8 4a6.8 6.8 0 1 0 0 13.6 6.8 6.8 0 0 0 0-13.6z', 'M15.8 15.8 20 20'],
  // Circular arrow
  refresh: ['M20 12a8 8 0 1 1-2.4-5.7', 'M20 4v4h-4'],
}

/** Render one rail glyph. */
export function RailIcon({ name, size = 17 }: { name: RailIconName; size?: number }) {
  const paths = PATHS[name]
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths.map(path => <path key={path} d={path} />)}
    </svg>
  )
}