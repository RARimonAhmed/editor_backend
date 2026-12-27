# Acceptance Document — Day 9 Command 44: Collaboration + Version Control

## Overview
This acceptance document verifies real-time collaboration, project version control, presence tracking, review comments, stakeholder review & approval workflow, role-based access control (RBAC), optimistic concurrency with conflict detection, and non-destructive snapshot restoration.

---

## 1. Collaboration & Versioning Architecture

```mermaid
flowchart TD
    Client1[Collaborator A] -->|Heartbeat / Cursor| Presence[Presence Service]
    Client2[Collaborator B] -->|Heartbeat / Cursor| Presence
    Presence -->|Realtime WS / SSE| Realtime[Realtime Service Broadcast]
    Client1 -->|Update with expectedVersion: N| Concurrency{Optimistic Concurrency Check}
    Concurrency -- Matches Current Version --> Apply[Apply Mutation & Bump Version N+1]
    Concurrency -- Stale Client Version --> Conflict[HTTP 409 Conflict Error]
    Apply --> Snapshot[Immutable Snapshot Stored]
    Client1 -->|Submit Review| ReviewWorkflow[Review & Approval Engine]
    ReviewWorkflow -->|Approve / Changes Requested| SignOff[Audit Timestamp & Digital Signature]
```

---

## 2. Core Capabilities

### 1. Presence Tracking
- **Heartbeat Endpoint**: `POST /api/v1/projects/:id/presence/heartbeat`
  - Ingests active user name, avatar, cursor playhead timecode, and active timeline track ID.
- **Roster Endpoint**: `GET /api/v1/projects/:id/presence`
  - Returns active collaborators in the project room.
  - Automatically sweeps users inactive for $> 60$ seconds.

### 2. Review & Approval Workflow
- **Review States**: `DRAFT` $\rightarrow$ `IN_REVIEW` $\rightarrow$ `APPROVED` | `CHANGES_REQUESTED`.
- **Submit for Review**: `POST /api/v1/projects/:id/review/submit` (requires `project:view` permission).
- **Reviewer Decision**: `POST /api/v1/projects/:id/review/decision` (restricted to `OWNER`, `EDITOR`, or `COMMENTER` review roles).
- **Status Inspection**: `GET /api/v1/projects/:id/review/status`.
- Emits `review_status_changed` realtime event upon every state transition.

### 3. Optimistic Concurrency & Conflict Detection
- Every project update requires `expectedVersion` or client base version.
- If server project version $> expectedVersion$:
  - The request is immediately rejected with `HTTP 409 Conflict`.
  - Error code: `CONCURRENT_MODIFICATION_CONFLICT` or `CONCURRENCY_CONFLICT`.
  - Details payload includes `{ currentVersion, expectedVersion, serverUpdatedAt, conflictingDevice }`.
  - **Critical Guarantee**: A stale client never overwrites newer changes from other collaborators!

### 4. Immutable Snapshots & Non-Destructive Restore
- Every saved project revision stores an immutable snapshot with a cryptographic SHA-256 hash.
- **Restore Endpoint**: `POST /api/v1/projects/:id/versions/:version/restore`
  - Restoring snapshot $V_n$ onto current project version $V_k$ creates forward version $V_{k+1}$ containing $V_n$'s timeline and canvas state.
  - Preserves entire non-destructive history and audit trail.

---

## 3. Verification & Test Evidence

Verified in `backend/tests/day9-backend-commands-acceptance.test.ts`:
- Presence heartbeat reports cursor timecode and active track; returns room roster: **Passed**
- Review submission to `IN_REVIEW` and reviewer approval to `APPROVED`: **Passed**
- Optimistic concurrency conflict rejection with HTTP 409 without overwriting newer work: **Passed**
- Snapshot creation and forward non-destructive restore: **Passed**

