# Combined P0 authorization validation

Exact parent: `778acb7349431ac0def732caa89fec2b04a2f380` (`house-os-3-11-parity`).

This integration branch contains only OA-011 user grants, OA-007 money authority, OA-012 Tools collection/action permissions, OA-017 generic verification boundaries, and OA-024 evidence access. Individual review PRs: #66, #67, #68, #69, #70.

Shared-route guards are additive and run before persistence. The money and room write-policy changes are combined without broad fallback grants. Focused interaction tests cover mixed task/payment writes and whole-request rejection.

No Production merge/deployment, migration, P1/P2 repair or DEVELOPMENT-mode change is part of this branch. Hosted acceptance must be reported separately from technical tests. Existing user-code exhaustion, optimistic UI feedback and missing synthetic Cleaning turnover fixtures may block operator acceptance; none is silently treated as passing.
