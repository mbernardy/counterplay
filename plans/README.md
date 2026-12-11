# Next-phase planning

Planning baseline: `b06ef2e`. No implementation is authorized by these drafts.

| Plan | Owner | Status | Planning dependency |
|---|---|---|---|
| [001 Shared foundation](001-shared-foundation.md) | Root + user | Shared planning basis | None |
| [002 Game experience](002-game-experience.md) | Game child | Reviewed and integrated | Shared foundation |
| [003 Cloud execution](003-cloud-execution.md) | Cloud child | Reviewed and integrated | Shared foundation |
| [004 Platform operations](004-platform-operations.md) | Platform child | Reviewed and integrated | Shared foundation; access requirements for cloud |
| [005 Human participation](005-human-participation.md) | Human child | Reviewed and integrated | Shared foundation; timing requirements for cloud |
| [006 Integrated sequence](006-integrated-sequence.md) | Root | Reconciled | All four child plans |

Root owns this index and the shared foundation. Children own only their assigned plan. Planning may run concurrently; implementation ordering is decided after root reconciles the four ticket proposals.
