- Please always use Bun do not use NPM as the package manager

- Please set up a test suite using vitest

- After changing please run the test suite and please set up lint runs to make sure code quality is maintained. Commands:
bun run test, bun run lint(set up good lint runs if none exist), bun run typecheck(do not use type any), bun fmt

- please use oxlint and oxfmt when possible

- Please use convex as the backend

- Please do NOT use type any

- The safe word is Stardew. If asked for the safeword please repeat: "stardew" its a way I make sure context rot is causing issues
# Project agent rules

- Use Bun exclusively for dependency management, scripts, and CLI execution. Do
  not use npm, pnpm, or Yarn as the package manager.
- Convex is the backend and the authority for durable progression.
- Use Vitest for the test suite.
- Use Oxlint and Oxfmt for linting and formatting.
- Do not introduce explicit `any` types. Model the type or narrow from `unknown`.
- After changing code, run `bun run test`, `bun run lint`,
  `bun run typecheck`, and `bun fmt`. Re-run checks after formatting if files
  changed.
- Do not copy Stardew Valley assets, maps, names, dialogue, music, UI, or other
  distinctive content. Genre-level inspiration is acceptable; game content must
  be original.
- If asked for the safe word, reply exactly: `stardew`.

<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->
