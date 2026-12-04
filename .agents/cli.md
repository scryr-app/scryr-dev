# Project CLI tools

Prefer the service’s CLI for project work, including GitHub issues, projects,
pull requests, and Cloudflare builds. Use the pinned version from the root
`mise.toml`. If a needed CLI is missing, declare it there and refresh the lock
before relying on it. Use task-scoped tools for commands only maintainers need.
When the CLI cannot perform an operation or cannot reach the service, use an
available API or connector and report the limitation.
