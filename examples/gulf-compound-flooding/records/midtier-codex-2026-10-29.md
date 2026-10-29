# Vendor case study: mid-tier runs

## Codex, gpt-6.1-sol (medium)

Study: `../codex-gpt-6.1-sol` (created as `~/HydroClaw/Gulf-codex-sol`). Started 2026-10-29T15:17:47.702Z, ended 2026-10-29T15:36:57.194Z.

| Request | Seconds | End | Tokens (weighted) | Input | Cached input | Output | Tool calls | Approval requests |
|---|---:|---|---:|---:|---:|---:|---|---|
| setup | 249 | complete | 135,310 | 46,726 | 791,424 | 9,442 | — | — |
| synthesis | 197 | complete | 109,119 | 44,896 | 578,304 | 6,393 | — | — |
| synthesis-fix-1 | 76 | complete | 112,368 | 72,177 | 383,232 | 1,868 | — | — |
| draft-study | 122 | complete | 69,902 | 29,640 | 379,008 | 2,361 | — | — |
| draft-methods | 27 | complete | 17,201 | 9,558 | 73,472 | 296 | — | — |
| draft-results | 22 | complete | 24,950 | 18,084 | 66,432 | 223 | — | — |
| **All requests** | **693** | | **468,850** | | | | | |

| Run of a plan | Seconds | Status | Failed steps |
|---|---:|---|---|
| q1 Galveston | 123 | complete | — |
| q2 Pensacola | 118 | complete | — |
| q4 Apalachicola | 148 | complete | — |
| q3 synthesis | 25 | complete | timing_comparison |
| q3 synthesis (after fix) | 4 | complete | — |

Run records: 61; scripts saved: 54; steps failed on a figure rule: 1; pipelines: 5.

| Section | Owner | Written | Numbers not in the records |
|---|---|---|---|
| Abstract | author | no | — |
| Introduction | author | no | — |
| Study Area and Data | agent | yes | none |
| Methods | agent | no | — |
| Results | agent | no | — |
| Discussion | author | no | — |
| Conclusions | author | no | — |
