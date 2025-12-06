import type { CareEvent, ConflictResolution } from '../models/types';
import dayjs from 'dayjs';
import { logger } from './logger';

/**
 * Conflict Resolution Policy: Last Write Wins (LWW)
 * 
 * Order of precedence:
 * 1. Compare version (higher wins)
 * 2. If same → compare updatedAtISO (newer wins)
 * 3. If same → compare lastModifiedBy lexicographically (alphabetically first wins)
 * 
 * Deletes always override updates (tombstone wins).
 */
export function resolveConflict(
  local: CareEvent,
  remote: CareEvent
): { winner: CareEvent; conflicts: ConflictResolution[] } {
  const conflicts: ConflictResolution[] = [];

  // Tombstone check: deletes always win
  if (remote.deleted && !local.deleted) {
    logger.conflict('Tombstone wins: remote delete overrides local update', { eventId: local.id });
    return {
      winner: { ...remote },
      conflicts: [{
        field: 'deleted',
        winner: 'remote',
        reason: 'Tombstone wins: remote delete overrides local update',
        localValue: false,
        remoteValue: true,
      }],
    };
  }

  if (local.deleted && !remote.deleted) {
    logger.conflict('Tombstone wins: local delete overrides remote update', { eventId: local.id });
    return {
      winner: { ...local },
      conflicts: [{
        field: 'deleted',
        winner: 'local',
        reason: 'Tombstone wins: local delete overrides remote update',
        localValue: true,
        remoteValue: false,
      }],
    };
  }

  // Compare versions
  if (remote.version > local.version) {
    conflicts.push({
      field: 'version',
      winner: 'remote',
      reason: `Remote version (${remote.version}) > local version (${local.version})`,
      localValue: local.version,
      remoteValue: remote.version,
    });
    return { winner: { ...remote }, conflicts };
  }

  if (local.version > remote.version) {
    conflicts.push({
      field: 'version',
      winner: 'local',
      reason: `Local version (${local.version}) > remote version (${remote.version})`,
      localValue: local.version,
      remoteValue: remote.version,
    });
    return { winner: { ...local }, conflicts };
  }

  // Versions are equal, compare timestamps
  const localTime = dayjs(local.updatedAtISO);
  const remoteTime = dayjs(remote.updatedAtISO);
  
  // Allow ±5 minute clock skew
  const skewMinutes = Math.abs(localTime.diff(remoteTime, 'minute'));
  
  if (skewMinutes <= 5) {
    // Only log warning if there's actual skew (> 0)
    if (skewMinutes > 0) {
      logger.conflict(`Clock skew detected (${skewMinutes}min), using lexicographic comparison`, { 
        eventId: local.id, 
        skewMinutes,
        localTime: local.updatedAtISO,
        remoteTime: remote.updatedAtISO 
      });
    }
    // Within clock skew (including 0), use lexicographic comparison
    if (remote.lastModifiedBy < local.lastModifiedBy) {
      conflicts.push({
        field: 'updatedAtISO',
        winner: 'remote',
        reason: `Timestamps within ±5min skew, remote lastModifiedBy (${remote.lastModifiedBy}) < local (${local.lastModifiedBy}) lexicographically`,
        localValue: local.updatedAtISO,
        remoteValue: remote.updatedAtISO,
      });
      return { winner: { ...remote }, conflicts };
    }

    conflicts.push({
      field: 'updatedAtISO',
      winner: 'local',
      reason: `Timestamps within ±5min skew, local lastModifiedBy (${local.lastModifiedBy}) < remote (${remote.lastModifiedBy}) lexicographically`,
      localValue: local.updatedAtISO,
      remoteValue: remote.updatedAtISO,
    });
    return { winner: { ...local }, conflicts };
  }

  // Outside clock skew, use actual time
  if (remoteTime.isAfter(localTime)) {
    conflicts.push({
      field: 'updatedAtISO',
      winner: 'remote',
      reason: `Remote timestamp (${remote.updatedAtISO}) is newer than local (${local.updatedAtISO})`,
      localValue: local.updatedAtISO,
      remoteValue: remote.updatedAtISO,
    });
    return { winner: { ...remote }, conflicts };
  }

  conflicts.push({
    field: 'updatedAtISO',
    winner: 'local',
    reason: `Local timestamp (${local.updatedAtISO}) is newer than remote (${remote.updatedAtISO})`,
    localValue: local.updatedAtISO,
    remoteValue: remote.updatedAtISO,
  });
  return { winner: { ...local }, conflicts };
}

/**
 * Merge two events field by field, applying conflict resolution
 */
export function mergeEvents(
  local: CareEvent,
  remote: CareEvent
): { merged: CareEvent; conflicts: ConflictResolution[]; wasMerged: boolean } {
  const { winner, conflicts } = resolveConflict(local, remote);
  
  // If events are identical (same version, timestamp, and all fields), no merge needed
  const isIdentical = 
    local.id === remote.id &&
    local.version === remote.version &&
    local.updatedAtISO === remote.updatedAtISO &&
    local.lastModifiedBy === remote.lastModifiedBy &&
    local.notes === remote.notes &&
    local.startISO === remote.startISO &&
    local.endISO === remote.endISO &&
    local.deleted === remote.deleted;
  
  if (isIdentical) {
    return { merged: winner, conflicts: [], wasMerged: false };
  }
  
  // If no meaningful conflicts (just version/timestamp differences but same data), not a merge
  if (conflicts.length === 0 && local.id === remote.id) {
    return { merged: winner, conflicts: [], wasMerged: false };
  }

  // Field-wise merge: take winner for conflicting fields, merge non-conflicting
  const merged: CareEvent = { ...winner };

  // Check each field for conflicts
  const fieldConflicts: ConflictResolution[] = [];

  if (local.notes !== remote.notes && local.notes && remote.notes) {
    if (winner.notes === remote.notes) {
      fieldConflicts.push({
        field: 'notes',
        winner: 'remote',
        reason: 'Notes conflict resolved by LWW',
        localValue: local.notes,
        remoteValue: remote.notes,
      });
    } else {
      fieldConflicts.push({
        field: 'notes',
        winner: 'local',
        reason: 'Notes conflict resolved by LWW',
        localValue: local.notes,
        remoteValue: remote.notes,
      });
    }
  }

  if (local.startISO !== remote.startISO) {
    if (winner.startISO === remote.startISO) {
      fieldConflicts.push({
        field: 'startISO',
        winner: 'remote',
        reason: 'Start time conflict resolved by LWW',
        localValue: local.startISO,
        remoteValue: remote.startISO,
      });
    } else {
      fieldConflicts.push({
        field: 'startISO',
        winner: 'local',
        reason: 'Start time conflict resolved by LWW',
        localValue: local.startISO,
        remoteValue: remote.startISO,
      });
    }
  }

  if (local.endISO !== remote.endISO) {
    if (winner.endISO === remote.endISO) {
      fieldConflicts.push({
        field: 'endISO',
        winner: 'remote',
        reason: 'End time conflict resolved by LWW',
        localValue: local.endISO,
        remoteValue: remote.endISO,
      });
    } else {
      fieldConflicts.push({
        field: 'endISO',
        winner: 'local',
        reason: 'End time conflict resolved by LWW',
        localValue: local.endISO,
        remoteValue: remote.endISO,
      });
    }
  }

  return {
    merged,
    conflicts: [...conflicts, ...fieldConflicts],
    wasMerged: conflicts.length > 0 || fieldConflicts.length > 0,
  };
}

