# Running Lettra Locally

## Prerequisites

- Node.js (with Corepack enabled, or `pnpm` installed globally)

## Run the Playground

From the repository root:

1. **Install workspace dependencies** (use `corepack pnpm` if `pnpm` is not installed globally):

   ```bash
   corepack pnpm install
   ```

2. **Build the `lettra` library** (required so `@templates/playground` can resolve `dist/` exports):

   ```bash
   corepack pnpm build
   ```

3. **Start the playground dev server**:

   ```bash
   corepack pnpm --filter @templates/playground dev
   ```

   Open http://localhost:3000 in your browser.

## Other Scripts

- `corepack pnpm dev` — Watch-mode library build (`tsup --watch`)
- `corepack pnpm test` — Run tests (`vitest run`)
- `corepack pnpm typecheck` — Type-check (`tsc --noEmit`)
- `corepack pnpm lint` — Run ESLint
