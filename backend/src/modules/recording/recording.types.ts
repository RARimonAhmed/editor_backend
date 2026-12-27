export type RecordingSessionMode = 'single' | 'multicam' | 'screen_cam' | 'audio_only';

export type RecordingSessionStatus =
  | 'created'
  | 'recording'
  | 'paused'
  | 'stopped'
  | 'processing'
  | 'completed';

export type StreamSourceType =
  | 'front_camera'
  | 'back_camera'
  | 'screen'
  | 'external_cam'
  | 'microphone'
  | 'system_audio';

export type StreamStatus = 'ready' | 'recording' | 'uploaded' | 'processing' | 'synced';

export interface RecordingStream {
  id: string;
  sessionId: string;
  sourceType: StreamSourceType;
  deviceLabel: string;
  resolution: string;
  framerate: number;
  audioChannels: number;
  mediaAssetId?: string;
  syncOffsetMs: number;
  status: StreamStatus;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface RecordingSession {
  id: string;
  userId: string;
  projectId: string;
  title: string;
  mode: RecordingSessionMode;
  status: RecordingSessionStatus;
  startTime?: string;
  endTime?: string;
  durationSeconds?: number;
  syncMasterStreamId?: string;
  streams: RecordingStream[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateRecordingSessionInput {
  projectId: string;
  title?: string;
  mode?: RecordingSessionMode;
  initialStreams?: Array<{
    sourceType: StreamSourceType;
    deviceLabel: string;
    resolution?: string;
    framerate?: number;
    audioChannels?: number;
  }>;
}

export interface RegisterStreamInput {
  sourceType: StreamSourceType;
  deviceLabel: string;
  resolution?: string;
  framerate?: number;
  audioChannels?: number;
  metadata?: Record<string, any>;
}

export interface UploadRecordingInput {
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileBase64?: string;
  durationSeconds?: number;
  syncTimestampMs?: number;
}

export interface MulticamSyncPlan {
  sessionId: string;
  masterStreamId: string;
  syncMethod: 'audio_waveform_correlation' | 'timecode_clock' | 'slate_clapper';
  confidenceScore: number;
  streamAlignments: Array<{
    streamId: string;
    sourceType: StreamSourceType;
    mediaAssetId: string;
    offsetMs: number;
    confidence: number;
  }>;
}

export interface CreateMulticamGroupInput {
  multicamGroupName?: string;
  insertIntoTimeline?: boolean;
  baseTrackIndex?: number;
}

