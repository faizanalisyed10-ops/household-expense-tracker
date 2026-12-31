# Agent guidance

## Project

An Android-first household expense tracker built with Expo, React Native,
TypeScript, Supabase, and PostgreSQL. Users can join multiple households,
record expenses, upload receipts, review AI-extracted information, and view
household spending analytics. See `docs/PRODUCT.md` for product scope.

## Security principles

- Treat the mobile client and all client-supplied data as untrusted.
- Enforce household membership and authorization in PostgreSQL with row-level
  security (RLS) for every household-owned table. Deny access by default;
  never rely on UI filters or client checks to protect data.
- Keep receipts in private storage. Authorize uploads and downloads against
  household membership; use short-lived signed URLs when needed.
- Keep Supabase service-role keys, AI provider keys, and other server secrets
  exclusively on trusted servers. Never include them in mobile code, public
  environment variables, logs, or version control.
- Validate inputs on trusted boundaries and treat receipt text and AI output
  as untrusted data. Require user review before saving extracted expenses.
- Verify both permitted access and denied cross-household access when changing
  database or storage authorization.

## Learn-first workflow

1. Read repository guidance and relevant code and documentation before editing.
2. Understand the user flow, data ownership, and security boundaries. State
   assumptions and clarify material uncertainty before depending on it.
3. Make small, focused changes within the requested scope. Explain unfamiliar
   concepts and implementation choices in plain language.
4. Run checks appropriate to the change and report results and limitations.
   Update documentation when behavior or scope changes.
## Engineering and learning rules

- For architectural changes, explain the proposed
  approach and tradeoffs before implementation.
  Do not implement until explicitly approved.

- For implementation tasks, explain the purpose
  of important new files, functions, dependencies,
  and concepts in the final summary.

- Do not introduce unnecessary dependencies,
  abstractions, or speculative features.

- Never remove, disable, or weaken security
  controls or tests simply to make a task pass.

- Before marking code complete, run applicable
  lint, typecheck, build, and tests.
  State clearly when a check could not be run.

- Do not commit changes, push to remote
  repositories, deploy, or perform destructive
  operations without explicit approval.

- Keep documentation aligned with implemented
  behavior; distinguish planned controls from
  implemented and verified controls.