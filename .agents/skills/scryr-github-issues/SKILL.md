---
name: scryr-github-issues
description: Resolve Scryr GitHub issues, synchronize issue labels and roadmap status, and name or link Scryr branches and pull requests. Use for bare issue numbers, Scryr roadmap or triage work, and issue-backed changes in scryr-dev or its example repositories.
---

# Scryr GitHub issues

## Resolve the issue and roadmap item

- Resolve `#147` or “issue 147” to `scryr-app/scryr-dev#147` even when working in an example repository. Honor an explicit issue URL or repository-qualified reference. Fetch the issue, current labels, state, and any linked PRs relevant to the task.
- Use the [Scryr roadmap](https://github.com/orgs/scryr-app/projects/1/views/3), GitHub Projects v2 project **1** owned by `scryr-app`. View **3** is a view within that project. Match the project item by the canonical issue URL or node ID. Check project-wide membership before adding an issue because view filters and pagination can hide an existing item.
- Prefer the GitHub connector for issue operations. For project fields and items, use authenticated `gh project view 1 --owner scryr-app`, `gh project field-list 1 --owner scryr-app --format json`, and `gh project item-list 1 --owner scryr-app --format json` with sufficient results or paginated GraphQL. Report project access errors separately from issue access and continue work that does not depend on the board.

## Keep the issue and roadmap current

- On a read-only request, inspect metadata and report any mismatch. For issue implementation, triage, or requested roadmap maintenance, add the existing issue by URL if missing and update its metadata to reflect the work. Reuse the repository's existing labels and the board's actual Status options. Inspect comparable items when intent is unclear. Keep unrelated labels, fields, and assignments intact. The roadmap displays repository issue labels, so update them on the issue.
- Add every newly filed issue to the roadmap and set **Backlog** unless work has started. Use `gh project field-list` to resolve Status options and `gh project item-edit` to change only Status.
- Move an open issue to **In progress** when work starts, when its branch is created, or when a linked PR opens. Any one condition is sufficient. Include draft PRs and keep **In progress** through review. Leave unrelated statuses alone.
- For reconciliation, check remote branches and open PRs, including their head branches, linked closing issues and explicit issue references. Match complete issue numbers in branch names such as `issue-139-branches`, `139-branches` or `feature/139-branches`. Ignore version numbers, partial matches and references to other repositories. Resolve each match to an open issue in the target repository before updating it.
- After merging, check the issue and all required companion work. Use **Done** only once the issue is closed. If work remains, keep the issue open or file a separate, scoped follow-up for independent outstanding work and add it to the roadmap. Leave closure to an authorized merge, GitHub automation or explicit user direction.
- Re-read the issue and project item after updates and report the actual labels, issue state and Status. Correct any open issue left in **Done** during reconciliation.

## Name and link branches

- Use GitHub's issue-linked branch workflow when authorized to create a remote branch. Reuse an existing branch for the same task when appropriate. Otherwise use a short lowercase kebab-case name such as `issue-147-health-cards`. For work without an issue, use a descriptive name such as `fix-card-hover`. Start with a letter and use plain ASCII letters, digits, and hyphens. Validate new names with `git check-ref-format --branch`. Honor an explicitly requested name or a repository rule.
- Establish the intended base from the repository's default branch or task instructions. For local-only work, create or use the branch locally. When opening an authorized PR, include `Refs scryr-app/scryr-dev#147` or the equivalent canonical reference, especially in example repositories. Use `Fixes scryr-app/scryr-dev#147` only when merging that PR should close the whole issue.

[GitHub branch naming guidance](https://docs.github.com/en/get-started/using-git/dealing-with-special-characters-in-branch-and-tag-names) · [Issue-linked branches](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-a-branch-for-an-issue)
