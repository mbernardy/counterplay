# Next-phase planning

Planning baseline: `b06ef2e`. No implementation is authorized by these drafts.

| Plan | Owner | Status | Planning dependency |
|---|---|---|---|
| [001 Shared foundation](001-shared-foundation.md) | Root + user | Shared planning basis | None |
| 002 Game experience | Game child | Planning in child worktree | Shared foundation |
| 003 Cloud execution | Cloud child | Planning in child worktree | Shared foundation |
| 004 Platform operations | Platform child | Planning in child worktree | Shared foundation; reconcile access with cloud |
| 005 Human participation | Human child | Planning in child worktree | Shared foundation; reconcile timing with cloud |

Root owns this index and the shared foundation. Children own only their assigned plan. Planning may run concurrently; implementation ordering is decided after root reconciles the four ticket proposals.
