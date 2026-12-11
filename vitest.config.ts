import { defineConfig } from 'vitest/config'

// dsh-costacean is a standalone plugin package outside the repository's pnpm
// workspace, so its suites live under this package's own tests/ directory.
// The repository-root vitest config only collects packages/*/*/tests, which
// is why this package carries its own include list.
export default defineConfig({
  test: {
    include: ['tests/**/*.spec.{ts,tsx}'],
    // Pin the host zone so a timezone test cannot pass only because the
    // machine happens to share the tested UTC offset.
    env: { TZ: 'UTC' },
  },
})
