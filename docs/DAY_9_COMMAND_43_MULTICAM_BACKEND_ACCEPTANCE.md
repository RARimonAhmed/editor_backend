# Acceptance Document — Day 9 Command 43: Multicam + Recording Backend

## Overview
This acceptance document verifies the Multicam and Live Recording backend infrastructure, session lifecycle management, multi-source camera metadata registration, integration of recorded streams into the standard `MediaAsset` pipeline, audio/timecode alignment synchronization, and automatic multicam group sequence construction.

---

## 1. Multicam Architecture & Lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant Client as Flutter App / Studio
    participant API as Recording Service
    participant Media as MediaAsset Pipeline
    participant Project as Project Timeline

    Client->>API: POST /sessions (mode: multicam)
    API-->>Client: Session Created (status: created)
    Client->>API: POST /sessions/:id/streams (register Cam 1, Cam 2, Mic)
    API-->>Client: Streams Registered
    Client->>API: POST /sessions/:id/start
    API-->>Client: Session Recording Active
    Client->>API: POST /sessions/:id/streams/:id/upload (Chunks / Tracks)
    API->>Media: mediaService.registerMedia / directUpload
    Media-->>API: MediaAsset Created (with thumbnails & waveforms)
    API->>Project: projectsService.addAsset()
    Client->>API: POST /sessions/:id/stop
    Client->>API: POST /sessions/:id/sync
    API-->>Client: MulticamSyncPlan (audio waveform & clock alignment)
    Client->>API: POST /sessions/:id/create-multicam-group
    API->>Project: Insert Aligned Tracks (Angle 1, Angle 2, Master Mic)
    API-->>Client: Multicam Group Sequence Created
```

---

## 2. API Endpoints Contract

### Session Management
- `POST /api/v1/recording/sessions`: Create recording session with initial stream definitions.
- `GET /api/v1/recording/sessions/:id`: Retrieve session metadata and camera streams.
- `POST /api/v1/recording/sessions/:id/start`: Transition session to `recording`.
- `POST /api/v1/recording/sessions/:id/stop`: Stop session and calculate final duration.

### Stream Sources & Uploads
- `POST /api/v1/recording/sessions/:id/streams`: Register camera or audio stream source:
  - Source types: `front_camera`, `back_camera`, `screen`, `external_cam`, `microphone`, `system_audio`.
  - Properties: `deviceLabel`, `resolution`, `framerate`, `audioChannels`.
- `POST /api/v1/recording/sessions/:id/streams/:streamId/upload`:
  - Uploads physical audio/video recording payload.
  - Automatically enters standard `mediaService` registration pipeline (preserves checksums, metadata, thumbnails, and waveforms).
  - Associates `mediaAssetId` with stream and adds asset to project assets.

### Multicam Synchronization & Timeline Sequencing
- `POST /api/v1/recording/sessions/:id/sync`:
  - Computes phase alignment and `syncOffsetMs` relative to master stream using audio cross-correlation and clock timestamps.
  - Returns `MulticamSyncPlan` with alignment confidence scores.
- `POST /api/v1/recording/sessions/:id/create-multicam-group`:
  - Automatically builds aligned tracks in the project timeline.
  - Offsets clip start positions based on computed sync offsets.
  - Mutes secondary microphones by default to avoid phase cancellation/echo.
  - Increments project version under optimistic concurrency.

---

## 3. Verification & Test Evidence

Verified in `backend/tests/day9-backend-commands-acceptance.test.ts`:
- Multicam session creation with primary and secondary camera sources: **Passed**
- Live recording start, payload upload, and normal MediaAsset pipeline integration: **Passed**
- Multicam stream synchronization with offset computation: **Passed**
- Synchronized multicam group tracks creation in project timeline: **Passed**

