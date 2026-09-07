# HOUSE OS — Canonical Architecture v1

**Status: 1.0 candidate · architecture reference and audit baseline, not a production certification.**

Audit baseline: `303b74492d7805d602977c2b8f2dfe3a66912fae` on `house-os-3-11-parity`, 5 September 2026. Corrections are isolated on `audit/canonical-architecture-v1`. The baseline production branch is not rewritten by this program.

## Start here

House OS is a technological companion for hospitality: it carries operational memory, context, coordination and verification so people can bring judgment, attention and care. A checklist is an act of respect for human limits, not a substitute for competence or a mechanism for pretending uncertainty has disappeared.

This reference has three separate layers: **intended architecture**, **observed implementation**, and **evidence of conformance**. A sentence in a design document does not prove the code obeys it. A passing test proves only the behavior and environment actually exercised.

| Document | What it controls |
|---|---|
| [Architecture](ARCHITECTURE.md) | Philosophy, shared vocabulary, operating architecture and system boundaries |
| [Architectural laws](LAWS.md) | Testable invariants and forbidden shortcuts |
| [Data ownership](DATA_OWNERSHIP.md) | Source authority, current stores, commands, clocks, event propagation and isolation |
| [Modules and design](MODULE_MAP.md) | Modules, Signals, Senses, Standards, Events, Daily Brief, UI contract and integrations |
| [Decision register](DECISIONS.md) | Recovered intent, implementation decisions, missing approval evidence and open decisions |
| [Developer manual](DEVELOPER_MANUAL.md) | How to change the system without silently changing its meaning |
| [Testing and assurance](QA.md) | Evidence standard, regression matrix, what has and has not been tested |
| [Roadmap](ROADMAP.md) | Structural correction, controlled operation, module completion and release gates |
| [Audit report](../audits/2026-09-05/REPORT.md) | Baseline defects, candidate corrections, residual risks and coverage limits |
| [Variance register](../audits/2026-09-05/VARIANCES.md) | Numbered findings, evidence, severity, owner and release consequence |

## Authority and change control

1. Explicit owner-approved operating decisions govern property policy. Retain their source and effective date.
2. This architecture governs technical interpretation. It must not manufacture an operating approval absent from the record.
3. Published Standards govern execution within their documented authority. A configuration file labeled `PUBLISHED` is an implementation fact, not by itself proof of managerial approval.
4. Code and database evidence describe actual behavior. Conflicts with the architecture are variances, not reasons to silently rewrite the architecture to excuse a defect.
5. Tests, logs and operational observation establish bounded evidence. CI green and a successful deployment are distinct from independent security assurance and real-operation acceptance.

When these layers disagree, record the conflict, retain history, and identify the deciding authority. Do not discard contradictory evidence or replace a missing fact with a reassuring progress percentage.

## Version discipline

The baseline is living. Every material change records its rationale, affected laws, data/permission impact, migrations, tests, rollout and rollback. Do not edit a historical accepted Standard in place; create a successor with explicit applicability. Documentation changes and their implementation travel in the same reviewed change set.

**A canonical architecture is a maintained reference, not ChatGPT memory.** Conversation history is discovery material. Repository-controlled documents and evidence are the durable handoff to any developer or future session.
