# Contributor Playbook

Use this workflow to take a Scryr issue from triage to a reviewable pull request. Keep the issue and roadmap in sync, work in the checkout served by the contributor’s OSS stack, and verify the behavior a reviewer should be able to reproduce. The workflow and checklist below reflect established repository guidance. Optional improvements are grouped at the end.

## Issue triage and roadmap synchronization

1. Resolve a bare number such as `#147` to `scryr-app/scryr-dev#147`, even from an example repository. An explicit URL or repository-qualified reference takes precedence. Read the issue, its open or closed state, labels, and linked PRs. For a bug, capture the version, platform, reproduction steps, and relevant logs.

2. Find the item by canonical issue URL or node ID in the full `scryr-app` project 1. View 3 can hide items through filters or pagination. For triage or implementation, add the existing issue by URL only after confirming it is absent project-wide. For a read-only request, report any mismatch. [Scryr roadmap · view 3](https://github.com/orgs/scryr-app/projects/1/views/3)

3. Apply relevant existing labels on the **repository issue**. The roadmap displays those labels. Set **Status** on the **project item** using the board’s current options. Inspect comparable items when classification is unclear and preserve unrelated labels, fields, and assignments.

| Work event | Roadmap action |
| --- | --- |
| Implementation begins | Select the current option for work in progress. |
| PR is ready for review | Select the review option. A draft or a push alone does not trigger this transition. |
| Fix lands or the user explicitly resolves the issue | Check linked work in all affected repositories, then select the completion option if the whole issue is resolved. Leave issue closure to an authorized merge, automation, or explicit instruction. |

Use `gh project field-list 1 --owner scryr-app --format json` to inspect Status options. Use `gh project item-list 1 --owner scryr-app --limit <sufficient-count> --format json` or paginated GraphQL to check membership. Use `gh project item-add` for a missing issue and `gh project item-edit` to update its Status. After edits, re-read both records and report actual labels, issue state, and project Status. If roadmap access fails, record that gap and continue independent issue work. [Issue workflow](.agents/skills/scryr-github-issues/SKILL.md)

## Main worktree and branch naming

From the primary checkout, normally `~/Github/scryr-dev`, run `git worktree list --porcelain` and `git status --short --branch`. The main worktree may already be on a feature branch. Read `CONTRIBUTING.md` and the affected component’s `AGENTS.md` before editing. Run Scryr mise tasks from the checkout root.

Reuse a suitable task branch. For a new branch, confirm the intended base, normally `main` for scryr-dev. Use short lowercase ASCII names starting with a letter, such as `issue-147-health-cards` or `fix-card-hover`. Validate with `git check-ref-format --branch issue-147-health-cards`. Keep local work local unless a remote branch is authorized, then use GitHub’s issue-linked branch workflow.

Preserve uncommitted work and the running stack. If switching branches would disrupt either, stay where it is safe and report the blocked switch. Use a separate worktree only on request, with available ports and isolated SQLite or cloud state. Serialize Git mutations in each checkout and preserve Git configuration. [Local development workflow](.agents/skills/scryr-local-development/SKILL.md)

## Verify a change in the running UI

1. Identify one visible outcome from the issue. For example, if a Health card’s test count changes, identify the diagram, block, card, and expected count from the current report.

2. Reuse the contributor’s existing `mise run contribute:oss` session. Check `curl -fsS http://127.0.0.1:8000/ready`, then open [the local Map](http://127.0.0.1:3000). The GraphQL endpoint is `http://127.0.0.1:8000/graphql`. Confirm the watcher serves the intended checkout and picked up the edit. Readiness alone only establishes that the server responds.

3. If the change depends on example data, load the current manifest into this local instance using the procedure below. Open the intended diagram, select the affected block or card, and perform the action from the issue. Compare the visible result with the expected value or interaction. For persistence changes, reload or reopen the diagram and repeat the observation.

4. Record the UI path, action, expected result, and observed result. If the UI is stale or unreachable, inspect the checkout, watcher output, and endpoint. Run independent component checks and identify the exact live step still unverified. Leave the contributor’s processes running. Start or restart a stack only on request.

## Integration with the example repositories

| Example and checkout | A concrete UI check |
| --- | --- |
| [Northwind Commerce](https://github.com/scryr-app/ex-northwind-commerce) · `~/Github/ex-northwind-commerce` | Open the storefront block for its Unit Tests or Playwright Health card. For a report change, compare the displayed result with the corresponding JUnit report. |
| [Legacy CRM](https://github.com/scryr-app/ex-legacy-crm) · `~/Github/ex-legacy-crm` | Open Email Notifications or Account Scoring. For a verification change, run that service’s task from the current manifest and inspect the corresponding result on its block. |

Choose the example that exercises the change. In each affected checkout, inspect its instructions, branch, status, and remotes. A remote may still name `scryr-sh`. Verify the canonical `scryr-app` destination before any remote write. Keep diffs, checks, and PRs scoped to their repositories.

When updating the example in the running instance is in scope, run the following from that example’s root with the Scryr CLI build under test. It loads the current `index.scry` and directs the upload to the contributor’s local Crystal server. Generate any reports the change requires using the example’s own instructions. Then open the diagram in the running Map and check the changed data. [Northwind connection guide](https://github.com/scryr-app/ex-northwind-commerce/blob/HEAD/docs/scryr-connections.md) · [Legacy CRM manifest](https://github.com/scryr-app/ex-legacy-crm/blob/HEAD/index.scry)

```sh
scryr push --path index.scry --manifest-dir . \
  --endpoint http://127.0.0.1:8000/graphql
```

## Pre-PR checklist

- [ ] Confirm the canonical issue, intended base, branch, and affected repositories. Reconcile issue labels and project Status for the current stage.

- [ ] Run the affected component checks from the Scryr root, such as `mise run verify:map`, `mise run verify:crystal`, or `mise run verify:manifest`. Run each changed example’s own relevant checks in its checkout.

- [ ] After integrating application changes, run `mise run verify`. For automation-only changes, run `mise run verify:automation`. For documentation-only changes, run the relevant documentation checks. Use `mise run pre-commit` only in an exclusively owned checkout because it applies broad fixes.

- [ ] For changed UI behavior, reproduce the issue’s action on the running stack and record what appeared. Identify the example and block when relevant. List any blocked check separately from passing checks.

- [ ] Review `git status` and the diff in every affected repository. Include only intended changes and generated assets. Preserve unrelated work and regenerate generated code through its owning build task.

- [ ] Prepare a focused PR against the intended base. Include the branch, changed files, checks and results, live observations, and outstanding integration issues. Use `Refs scryr-app/scryr-dev#147` for related work, including example PRs. Use `Fixes scryr-app/scryr-dev#147` only when that merge should close the whole issue.

- [ ] When the PR is ready for review, update and re-read the roadmap item. Report the resulting Status. Merge, publish, or deploy only when requested.

[Contributor commands and verification suites](CONTRIBUTING.md) · [Repository working agreements](AGENTS.md)

## Proposed improvements

- **PR template for live verification.** Add optional fields for diagram and block, action, expected result, observed result, and any blocker. This would make a reviewer’s reproduction path easy to copy.

- **Read-only roadmap audit.** Add a report that flags missing project items and review-ready PRs whose issues still show work in progress. A maintainer could review the findings before changing metadata.
