# 🗺️ Map

Frontend for the Scryr architecture map.

Vite+ runs development, builds, tests, formatting, linting, and type checks.
Package scripts use `vp exec` for Playwright, GraphQL generation, and build
preparation. Root mise tasks remain the contributor and CI entrypoints.
Mise provides Node.js and npm. The Map setup task installs the locked project
dependencies with `npm ci`, including the version of Vite+ used by all package
scripts. From this directory, `npm run check` runs formatting, lint, and
TypeScript checks together.

## What It Does

- renders the 3D map UI
- fetches block data from `crystal` over GraphQL
- displays regions, lines, labels, and detail cards

## GraphQL Workflow

`Map` uses:

- The Fetch API for the GraphQL client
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
TanStack Router and Query Devtools are disabled by default. To enable both in
local development, set `VITE_TANSTACK_DEVTOOLS=true`.

Set `VITE_SCRYR_AUTH_MODE=clerk` only when building or testing a hosted
Clerk-backed frontend.

For the read-only demo, set `VITE_SCRYR_AUTH_MODE=demo` and
`VITE_TURNSTILE_SITE_KEY` to the public site key for the frontend hostname.
The server must also run in demo mode. The browser exchanges the Turnstile
challenge for a short-lived session at `/demo/session` on the API host.
A page reload reuses the session in the same tab until expiry. The demo opens
Northwind Dev when available and honors diagram links.

Vercel Production and Preview builds require an absolute HTTPS
`VITE_GRAPHQL_ENDPOINT` and either demo configuration or
`VITE_SCRYR_AUTH_MODE=clerk` with `VITE_CLERK_PUBLISHABLE_KEY`.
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

In the editor, press F12 on a `ManifestRef(identifier=...)` value to jump to the
matching manifest declaration in the current file.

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

- **Industrial Forest** uses IBM Plex Sans and includes Light Mode, the original ribbed blocks and matte cards, daylight, and the original camera view.
- **Scholarly Grimoire** uses Source Serif 4 and includes Dark Mode, gilt leather covers, parchment cards tinted to their blocks with ivory text, warm reading light, brass connections, and walnut floorboards.
- **Luminous Crystal** uses Inter and includes Dark Mode, dark crystal materials, layered glowing edges, violet connections, a subdued grid, and an elevated camera view.
- **Celestial Observatory** uses Public Sans and includes Dark Mode, midnight-blue precision instruments, brushed-brass orbital engravings, starlight, and a slowly moving celestial highlight.
- **Porcelain Reverie** uses Lato and includes Light Mode, glazed ivory ceramic, cobalt botanical borders, delicate gold details, and kintsugi cracks.
- **Sunken Sanctuary** uses Nunito Sans and includes Dark Mode, ocean-blue wave-carved blocks, translucent sea-glass surfaces, and a still ocean-blue floor.
- **Velvet Oracle** uses Roboto Slab and includes Light Mode, deep plum velvet with a soft lavender sheen, warm gold lighting, and gold connections.

Region labels sit flat in front of each region. Connections pass beneath them, so the text stays visible and the cards remain clear. The labels use the theme’s font and an opaque background with at least 4.5:1 text contrast.

![Northwind in Luminous Crystal with floor labels covering the connection lines](docs/northwind-region-labels.png)

Each preset in `src/theme/theme.ts` owns its mode, font and palette. Its typed
`ThemeAppearance` in `src/theme/appearance.ts` defines textures, face and card
shapes, materials, lighting, floor, regions, connections, and view. When adding a
preset, add its corresponding `DiagramTheme` member to the SDK and to the
picker's source mapping.

`Theme.toCSSVariables()` supplies semantic colors on the document root at startup and on each theme change, including portaled controls and card DOM roots. Use those properties in DOM styles. WebGL materials and canvas textures consume the corresponding resolved theme colors directly. Card backgrounds also inherit the rendered block tint. See [Map color tokens](THEME-COLORS.md) for the full inventory and values for each preset.

Each `ThemeAppearance.cardPalette` defines foreground and background pairs for card
status and actions. Card surfaces expose these as `--card-status-<tone>`,
`--card-status-<tone>-text`, `--card-action`, and `--card-action-text`.

A diagram opens with the `Diagram.theme` set in its source. Diagrams without a
theme open in Luminous Crystal. A dock selection previews the theme in Map and
shows the proposed `Diagram.Theme` enum value in the source editor. Select
**Update index.scry** under the chosen preset to save it to writable source.
If the editor already has unsaved changes, the theme joins that draft for
**Save and Run**. Changing themes rebuilds the 3D scene while keeping the editor,
its draft, and map selection mounted.

The editor frame and controls share the title bar and dock’s glass palette. The selected diagram theme supplies the source background, syntax colors, gutter, caret, and selection.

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

## Compare deployment environments

Publish each deployment's `index.scry` with its own `SCRYR_DEPLOYMENT` value.
Use the same diagram variable name across deployments. Open a published
environment in Map and click **Compare environments** beside **Enlarge Card**.
Choose another published environment to open it above the current map. The dock
changes card types, camera controls, and theme in both views. Selecting
**Isometric** or **Top Down** recenters each visible diagram and resets its
zoom to fit the pane, even if that view is already selected. Remove the
comparison to return to the full-height map.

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
Technology chips show logos with names on hover and accessible labels. Only entries with logos appear. Card
padding and panel gaps are compact, with tighter spacing when docked.
Resource links and technology lists remain fully visible.

Every card uses blending occlusion: a depth-tested mask reveals the transformed
DOM below the transparent scene canvas. This clips cards as they slide out from
behind blocks, while the foreground pass keeps focused cards above the diagram.
All masks share a stacking range within an isolated scene stacking context.
Hover over a visible card to follow its links directly. The card under the
pointer owns the hover preview, so cards behind it stay in their slots.
Use **Enlarge Card** to read, select text, and scroll through the full card.

Run `mise run verify:cards` for browser checks of card focus, layout reflow,
comparison, scrolling, and return to the diagram using isolated fixture data.

Info cards consume `languages`, `frameworks`, and `metricTools` arrays. Metric
chips combine monitoring, tracing, and logging tools. Ownership uses the single
`owners` string.
Authentication is not an Info card field.

## Child diagrams

Blocks open with **Info** docked when available. For a block with a
`contains_diagram` connection, select **Child Diagrams** in the toolbar.
Each child has a titled, top-down preview that uses the active diagram theme’s block and connection colors. While the parent is open, Map
loads the child blocks and prepares their layout in the background. Choose **Enter the Diagram** in the preview’s upper-right corner to
zoom into the block, then use **Back** above the map to return. The diagram picker lists top-level diagrams.

## Manifest card types

`Manifest.card_types` controls the cards each block exposes. The bottom toolbar
shows Info, Runtime, Setting, Vulnerabilities, Tests, and Metrics in that order.
Existing manifests infer their cards from configured evidence sources. An
explicit empty list creates a block with no cards. For the Python declarations, see the [Manifest SDK](../manifest/scryr/README.md).

- **Info** shows the description, technology logos, and named documentation and website links.
- **Tests** shows evidence for the diagram's exact Git revision. One card per
  block charts the outcomes of its JUnit reports using their collector titles.
  Scroll the docked card to see more reports. Every outcome bar in the diagram
  uses the same break interval of 10, 100, 1,000, or 10,000 tests. The largest
  current report sets the interval. Hover
  over a segment to see the running test count through that segment.
  Enlarge the card to see individual cases, run links, failing
  connections, lint and type checks, and k6 results. Individual test-file bars use
  10 tests per segment. Hover a test path or individual test name to copy it. Reporter titles end in
  JUnit; the JUnit Test Summaries overview appears only for multiple reporters.
  Each test suite lists failures, errors, passed tests, and skipped tests in that order.
  Use **+** to expand an individual test and **−** to collapse it, including under
  Needs attention. Expanded tests show their duration and up to three lines of
  runner output. Newly collected JUnit reports preserve
  failure messages, skip reasons, and per-test stdout/stderr; older reports may
  have no recorded output.
- **Vulnerabilities** shows Trivy findings for the selected revision, including
  the scanned target and image digest when available.
- **Setting** connects each public environment variable to its sources. Each
  source shows the value it sets in that environment. The Secrets section lists names.

## Anonymous demo engagement

The cloud deploy workflow passes the existing GitHub variable
`PUBLIC_POSTHOG_PROJECT_TOKEN` to Vite as `VITE_POSTHOG_PROJECT_TOKEN`.
Only demo mode on scryr.app sends events to PostHog US. Missing tokens and
Do Not Track disable collection. No analytics cookies, session replay, person
profiles, diagram content, URLs or credentials are sent by this integration.

In PostHog, build a funnel from `demo_arrived` to `demo_access_granted` to
`demo_map_ready` (a nonempty layout). For the final step use any of
`demo_camera_moved`, `demo_card_selected` or `demo_child_opened`. Inspect
`demo_verification_failed` and `demo_map_failed` separately because retries
can succeed. Each event is sent at most once per page load, with a new random
distinct ID on reload. Count unique IDs, not the sum of interaction counts.

Filter by `from_docs = true` for visits with a scryr.dev referrer. Compare
against docs clicks in aggregate. Browsers can suppress referrers or block
events, and the two domains do not share visitor IDs.
