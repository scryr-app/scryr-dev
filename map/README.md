# 🗺️ Map

Frontend for the Scryr architecture map.

Vite+ runs development, builds, tests, formatting, linting, and type checks.
Package scripts use `vp exec` for Playwright, GraphQL generation, and build
preparation. Root mise tasks remain the contributor and CI entrypoints.
Mise pins Vite+ and prefers the project-local `vp` after dependency installation;
the mise-installed copy bootstraps fresh checkouts. `vp install --frozen-lockfile`
uses the checked-in npm lockfile.
`vp run check` runs formatting, lint, and TypeScript checks together.

## What It Does

- renders the 3D map UI
- fetches block data from `crystal` over GraphQL
- displays regions, lines, labels, and detail cards

## GraphQL Workflow

`Map` uses:

- `graphql-request` for the GraphQL client
- `@tanstack/react-query` for fetching and caching
- `graphql-codegen` to generate TypeScript types and query hooks

The generated client code lives in `src/graphql/generated.ts`, with shared schema
types in `src/graphql/schema.generated.ts`. Do not edit these files directly;
they are overwritten on each codegen run.

When you add or change GraphQL operations:

1. Update `src/graphql/**/*.graphql`.
2. Make sure the GraphQL server is available at the endpoint configured by `mise`.
3. Run `mise run contribute:generate:graphql`.
4. Import the generated hooks in your components.

Example:

```tsx
import { useGetBlocksQuery } from "@/graphql/generated";

export function Example() {
	const { data, isLoading, error } = useGetBlocksQuery();

	if (isLoading) return <div>Loading...</div>;
	if (error) return <div>Failed to load.</div>;

	return <pre>{JSON.stringify(data?.blocks, null, 2)}</pre>;
}
```

Relevant files:

- `src/graphql/queries.graphql`: GraphQL operations
- `src/graphql/client.ts`: GraphQL client setup
- `src/graphql/generated.ts`: generated types and hooks
- `codegen.yml`: codegen configuration

## Local Defaults

- dev server: `http://localhost:3000`
- GraphQL endpoint: `http://localhost:8000/graphql`
- auth mode: `local`

These defaults come from the root `mise.toml`.

Personal overrides should go in untracked `mise.local.toml` at the repository
root.
Set `VITE_SCRYR_AUTH_MODE=clerk` only when building or testing a hosted
Clerk-backed frontend.

Vercel Production and Preview builds require `VITE_SCRYR_AUTH_MODE=clerk`,
`VITE_CLERK_PUBLISHABLE_KEY`, and an absolute HTTPS `VITE_GRAPHQL_ENDPOINT`.
The prebuild check rejects incomplete hosted configuration instead of silently
shipping local authentication. Rebuild after changing these variables because
Vite embeds them in the frontend bundle. The Clerk publishable key must belong
to the same instance as the server's `CLERK_SECRET_KEY`.

Run the configuration regression checks with
`vp test run scripts/check-hosted-config.test.mjs` from `map/`.

## Source editor

The Python console loads the selected diagram's stored source using
`manifestDocument`, runs the actual `manifest/scryr` SDK in a fresh Pyodide worker,
and commits through `saveManifestDocument`. Revisions protect against lost updates;
all diagrams from one entrypoint are saved together. Successful saves invalidate
the diagram list and blocks cache immediately. Organization changes discard the
previous editor session and cancel its Python worker.

`scryr serve` injects a same-origin `/graphql` runtime configuration into its
embedded UI, so custom ports work without rebuilding. Only the registered local
entrypoint can be written. Cloud mode edits stored snapshots, not Git or local disk.

Regression checks:

```bash
mise run verify:editor
```

This builds the standalone binary, copies it outside the checkout, and uses
Chrome to test local disk saves, reload/restart, invalid/conflicting drafts,
stored-source saves, and `--watch`. Chrome and access to jsDelivr are required.
Development and builds refresh `src/pyodide/sdkSources.generated.json` from
`../manifest/scryr` when the full checkout is available. Commit this generated
file when changing the SDK. Standalone builds (including Vercel) use the checked-in
bundle; the SDK is never read from disk at runtime.
Frontend state tests also run in the normal `vp test run` suite; Rust source-storage
tests exercise both SQLite and libSQL transactions and organization isolation.

## Diagram themes

The palette button selects a complete theme:

- **Industrial Forest** includes Light Mode, the original ribbed blocks and matte cards, daylight, and the original camera view.
- **Scholarly Grimoire** includes Dark Mode, gilt leather covers, parchment cards tinted to their blocks with ivory text, warm reading light, brass connections, and walnut floorboards.
- **Luminous Crystal** includes Dark Mode, dark crystal materials, layered glowing edges, violet connections, a subdued grid, and an elevated camera view.
- **Celestial Observatory** includes Dark Mode, midnight-blue precision instruments, brushed-brass orbital engravings, starlight, and a slowly moving celestial highlight.
- **Porcelain Reverie** includes Light Mode, glazed ivory ceramic, cobalt botanical borders, delicate gold details, and kintsugi cracks.
- **Sunken Sanctuary** includes Dark Mode, ocean-blue wave-carved blocks, translucent sea-glass surfaces, and a rolling sea-foam wave floor.
- **Velvet Oracle** includes Light Mode, deep plum velvet with a soft lavender sheen, warm gold lighting, and gold connections.

Each preset in `src/theme/theme.ts` owns its mode and palette. Its typed
`ThemeAppearance` in `src/theme/appearance.ts` defines textures, face and card
shapes, materials, lighting, floor, regions, connections, and view. Add a preset
and appearance definition to extend the chooser; mode is never stored separately.

Selection updates immediately and persists in `selectedTheme`. Legacy palette and
`diagramMode` settings resolve to the corresponding complete theme. Changing themes
rebuilds the 3D scene while keeping the editor, its draft, and map selection mounted.

The Pyodide console follows each theme with coordinated syntax colors and surfaces. Console text uses 97% opacity (3% transparency).

Drag the console’s top bar to reposition it. Its controls remain clickable, and dragging and resizing keep the panel within the viewport.

## Card focus

Click **Enlarge Card** and then choose a
subtly highlighted card or slot tab. Escape or clicking **Enlarge Card** again
cancels selection. The actual 3D card moves toward the camera, turns
face-on, and enlarges to fit most of the canvas while preserving its proportions.
The surrounding diagram stays visible behind it around the edges. Camera
navigation is paused while reading; the camera itself does not move.

Use **Add card** to search block names and card types and arrange more cards in
the foreground. Remove a card to return it to its block, or temporarily expand
one and use **Back to group** to restore the comparison. Escape closes the picker
first, then an expanded card, then Focus mode. **Back to diagram** returns all
cards to their original slots. The editor and normal toolbar reappear with their
previous state. Opening focus again starts with one card.
Clicking a focused card’s title or its close button also returns to the regular canvas.

## UI styles

DOM components use colocated `*.module.css` files imported as `styles`. Keep
layout, interaction states, and animations in those modules. `src/styles.css`
contains only shared browser defaults and theme variables; dynamic theme values
and panel geometry can still use inline styles. Vite handles CSS Modules without
an additional styling plugin.

## Card content and layout

All card interiors are ordinary React DOM rendered by `CardSurface` through
Drei's `<Html transform>`. There is one rendering path, with no browser flags,
query switches, HTML textures, UIKit components, or DOM rasterization. Three.js
renders the physical frames and scene and owns the existing slide/focus motion.

`CardSurface` supplies a scrollable CSS container and theme variables:
`--card-text`, `--card-muted`, `--card-link`, and `--card-inset`. New cards should
return normal React elements, CSS Modules, SVG, tables, or chart components.
The shared React Query context is bridged into the DOM root for card data hooks.
Chart libraries should measure their container (for example with ResizeObserver)
and keep tooltips/popovers inside the card rather than portaling to document.body.
Do not add another canvas or renderer for card placement.

Docked cards lay out at 420 CSS pixels wide. Focus, comparison, expansion, and
viewport resizing change the actual CSS width/height to match the available
screen area; container queries reflow content instead of merely magnifying it.
The same mounted content stays with its frame during all transitions, preserving
component state and browser scroll positions where the new dimensions allow.
Descriptions render GitHub-flavored Markdown (including tables, task lists,
strikethrough, and fenced code). Docked cards use a compact details section and
side-by-side Stack and Metric tools sections with light padding. Descriptions
are truncated to two lines; type, owner, custom links, and technology icons
remain visible. Enlarged cards show an eight-line-height
preview with **Show more** / **Show less** for longer content. Raw HTML is omitted.
Card links have no underlines or link icons. Card titles remain clickable without an expand icon.
Technology chips show logos with names on hover and accessible labels. Card
padding and panel gaps are compact, with tighter spacing when docked.
Resource links and technology lists remain fully visible.

Every card uses blending occlusion: a depth-tested mask reveals the transformed
DOM below the transparent scene canvas. This clips cards as they slide out from
behind blocks, while the foreground pass keeps focused cards above the diagram.
All masks share a stacking range within an isolated scene stacking context.
Only focused card content accepts DOM input; unfocused/hidden card content is
inert so it cannot steal map navigation or slot selection. Use **Enlarge Card**
to read, select text, scroll, and follow card links.

Run `mise run verify:cards` for browser checks of card focus, layout reflow,
comparison, scrolling, and return to the diagram using isolated fixture data.

Info cards consume `languages`, `frameworks`, `deployments`, and `metricTools`
arrays. Deployment chips include IaC tools; metric chips combine monitoring,
tracing, and logging tools. Ownership uses the single `owners` string.
Authentication is not an Info card field.

## Builds & releases card

Manifests with a typed `delivery` configuration get a **Builds & releases** card,
available through the toolbar, individual card slots, and the focus picker.
The card reads typed GraphQL delivery observations collected by the CLI through
GitHub CLI; opening the card does not run workflows or contact deployment targets.
Collection and verification settings are declared in `GitHubDelivery.tasks`,
with typed `collect` and `verify` entries for the observation limit and attestation
verification. Forge supplies tool versions; delivery task settings belong to the
delivery definition in `index.scry`.

Builds, artifact inventory, published releases, and recorded deployments are
shown separately. A successful GitHub deployment is labeled as reported status;
running code stays unverified until a workflow supplies runtime evidence.
Runtime details preserve the observed digest distribution during a mixed rollout,
including replica readiness, probe time, schema identity, and configuration identity.
Stale evidence remains visible with its timestamp and is not presented as current.

Rollback candidates display the server's evidence checks and one of **Unknown**,
**Blocked**, or **Eligible under policy**. The card does not execute rollback.
Provenance is shown per artifact, while reproducibility remains **Not tested**;
a successful workflow or provenance verification does not prove a repeat build
produces identical bytes. Collection errors and missing permissions appear in
the evidence-source panel instead of becoming empty successful results.

## Security card

A manifest with a named Trivy collection gets a **Security** card in the toolbar,
block slots, and focus picker. Scryr displays dependency vulnerability evidence
for the diagram's Git commit when a scan exists. When the only evidence is for
another commit, the card says the current commit has no scan. For diagrams
without revision metadata it displays the available scan with its Git commit.

## Performance card

A manifest with a named k6 collection gets a **Performance** card in the toolbar,
block slots, and focus picker. The card shows the test scenario, environment,
measured request rate, p95 latency, and HTTP error rate. The run passes when
latency and error rate are both below their thresholds.

Scryr prefers the report for the diagram's commit. If only another commit has
evidence, the card shows that commit and the report link when available.
