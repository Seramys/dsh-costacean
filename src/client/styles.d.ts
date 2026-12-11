/**
 * Type declarations for the stylesheets the client imports.
 *
 * The plugin bundle is built by the host's web bundler, which resolves CSS
 * modules; TypeScript only needs to know the shapes.
 */

declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>
  export default classes
}

declare module '*.css'
