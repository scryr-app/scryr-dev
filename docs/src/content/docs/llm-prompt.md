---
title: Generate index.scry with an LLM
description: Give humans a reviewable diagram of agent-written software with a repository-grounded Scryr manifest.
---

AI agents can create software faster than a reviewer can reconstruct its runtime shape from a diff. A generated `index.scry` gives that reviewer a typed, explorable account of the system: its components, connections, owners, deployment targets, and source links.

Use a coding agent that can read your repository. Paste the prompt below; it asks the agent to inspect real runtime boundaries before authoring and to avoid fabricated architecture. The resulting `.scry` file belongs in the same review as the code it describes.

```text title="Prompt of manifest conjuration"
You are working inside my software repository. Examine the repository thoroughly and create an accurate Scryr architecture manifest at index.scry.

Goal
Represent the architecture that actually exists so humans and coding agents can explore it with Scryr. Do not invent services, dependencies, owners, integrations, versions, or links that the repository does not support.

Scryr model
- A .scry file is executable Python.
- Import public models from scryr: Manifest, Diagram, Info, Connection, ConnectionType, Link, Forge, and ManifestQuery as needed.
- Import enums and value types from scryr.types when useful.
- Each real deployable, application, datastore, queue, worker, external integration, or important infrastructure boundary may become one public Manifest variable.
- Set a display title and a stable identifier for each important component, using repository-relative identities such as "apps/web" or "services/catalog-api".
- Import Connection and pass the declared block as its target, for example connections=[Connection(target=api)]. For a forward reference, use ManifestRef(identifier="services/catalog-api").
- Add at least one public Diagram. A Diagram may use an explicit manifests list or a ManifestQuery, never both.
- Prefer a small number of useful diagrams over one enormous undifferentiated view.
- Use ConnectionType.calls, pulls_from or publishes_to when the direction and meaning are clear. Use ConnectionType.contains_diagram with a Diagram target for a useful internal view.
- Reuse current_environment() for real deployment differences. Keep the same diagram variable across deployments. Preserve existing theme and card choices.

Investigation
1. Read the main README and contribution/build instructions.
2. Inspect workspace/package manifests, lockfiles, containers, infrastructure, CI workflows, deployment config, API schemas, and executable entrypoints.
3. Identify runtime boundaries and data/control flow, not just folders.
4. Derive languages, frameworks, deployment targets and IaC tools, owners, metric tools, documentation links, and source repositories only from evidence.
5. Notice background workers, scheduled jobs, message brokers, databases, third-party APIs, and CI/CD paths.
6. Inspect CI report outputs, monitoring queries, public configuration and local startup tasks. Distinguish configured tools from observed results.

Authoring rules
- Keep the file readable and typed. Reuse component variables in Diagram.manifests.
- Add Info(description=...) that explains responsibility and interactions in one or two precise sentences.
- Add tags for meaningful filtering, not decorative labels.
- Add repository links through Info.website using Link(title="Source", http_url=...) only when the canonical repository URL is known.
- Use supported Scryr enums when you can verify them; omit uncertain optional fields rather than guessing.
- Model directed connections according to the actual dependency or call direction used by the repository.
- If the repository is a monorepo, group components logically and consider multiple diagrams for system context, runtime flow, and operations.
- Add typed collectors only for verified inputs. For example, use JUnitCollector with a stable identifier and a report_path relative to index.scry. Use distinct identifiers per suite. Omit card_types to infer cards unless an explicit selection is needed.
- Only declare LocalService for a verified foreground command and loopback probe. Do not start services, upload diagrams or run collectors as part of generation.
- Do not include secrets, credentials, internal tokens, or sensitive environment values.

Validation
- Review the entrypoint and imported modules before execution. For trusted code, run scryr format and scryr check if available. Otherwise describe the checks still needed.
- Fix every formatting, lint, typing, execution, missing-reference, duplicate-identifier, and diagram-rule error.
- If scryr is unavailable, still check that the file is valid Python and that each connection targets the appropriate declared Manifest or child Diagram.

Deliverable
Create or update only index.scry unless a supporting local module is clearly necessary for readability. Then summarize:
- the components and diagrams created,
- the strongest repository evidence used,
- any declared collectors, their input requirements and the commands a reviewer can run,
- any uncertain areas intentionally omitted,
- whether scryr check passed.

Begin by inspecting the repository; do not ask me to describe architecture that can be derived from the code.
```

:::caution[Review before execution]
A `.scry` manifest is Python. Inspect agent-written code before running it, especially in an unfamiliar repository.
:::

That review boundary is intentional: Scryr lets an agent do the high-volume repository investigation while leaving a plain-text, typed artifact for a human to verify.

After the agent finishes:

```sh
scryr check
scryr serve --watch
```

## Review the result

[Explore the Map](/explore/) and trace one request you know well. Check the direction of each connection against the implementation. Then [add a report](/collectors/) to the component you change most often.
