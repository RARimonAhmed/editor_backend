import { logger } from '../../core/logger.js';
import { realtimeService } from '../realtime/realtime.service.js';

export interface PresenceUser {
  userId: string;
  name?: string;
  avatarUrl?: string;
  role?: string;
  cursorTimecode?: number;
  activeTrackId?: string;
  lastSeenAt: string;
}

export class PresenceService {
  // Map of projectId -> Map<userId, PresenceUser>
  private rooms = new Map<string, Map<string, PresenceUser>>();

  heartbeat(
    projectId: string,
    userId: string,
    data: {
      name?: string;
      avatarUrl?: string;
      role?: string;
      cursorTimecode?: number;
      activeTrackId?: string;
    } = {}
  ): PresenceUser {
    let room = this.rooms.get(projectId);
    if (!room) {
      room = new Map<string, PresenceUser>();
      this.rooms.set(projectId, room);
    }

    const now = new Date().toISOString();
    const existing = room.get(userId);

    const user: PresenceUser = {
      userId,
      name: data.name || existing?.name || `Creator_${userId.slice(0, 6)}`,
      avatarUrl: data.avatarUrl || existing?.avatarUrl,
      role: data.role || existing?.role || 'EDITOR',
      cursorTimecode: data.cursorTimecode ?? existing?.cursorTimecode ?? 0,
      activeTrackId: data.activeTrackId || existing?.activeTrackId,
      lastSeenAt: now,
    };

    room.set(userId, user);

    // Notify room of presence update
    realtimeService.publish('presence_update', `project:${projectId}`, {
      projectId,
      user,
      totalActive: room.size,
    });

    return user;
  }

  leave(projectId: string, userId: string): void {
    const room = this.rooms.get(projectId);
    if (!room) return;

    if (room.has(userId)) {
      room.delete(userId);
      realtimeService.publish('user_left', `project:${projectId}`, {
        projectId,
        userId,
        totalActive: room.size,
      });
    }

    if (room.size === 0) {
      this.rooms.delete(projectId);
    }
  }

  getPresence(projectId: string): { projectId: string; activeUsers: PresenceUser[] } {
    const room = this.rooms.get(projectId);
    if (!room) {
      return { projectId, activeUsers: [] };
    }

    // Filter out users inactive for > 60 seconds
    const threshold = Date.now() - 60000;
    const active: PresenceUser[] = [];

    for (const [userId, user] of room.entries()) {
      if (new Date(user.lastSeenAt).getTime() >= threshold) {
        active.push(user);
      } else {
        room.delete(userId);
      }
    }

    return { projectId, activeUsers: active };
  }
}

export const presenceService = new PresenceService();

