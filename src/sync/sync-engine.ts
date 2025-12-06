import type { CareEvent, Operation } from '../models/types';
import {
  getAllEvents,
  insertEvent,
  updateEvent,
  getPendingOperations,
  markOperationSynced,
  getServerState,
  updateServerState,
  getOperation,
} from '../db/database';
import { mockCloudAPI } from '../api/mock-cloud-api';
import { mergeEvents } from '../utils/conflict-resolution';
import { nowISO } from '../utils/time';
import { v4 as uuidv4 } from 'uuid';
import { logger } from '../utils/logger';

export interface SyncResult {
  success: boolean;
  syncedOps: number;
  rejectedOps: number;
  conflicts: number;
  error?: string;
}

/**
 * Sync Engine: Handles offline queue, conflict resolution, and deterministic merge
 */
export class SyncEngine {
  private isOnline: boolean = true;
  private isSyncing: boolean = false;
  private retryCount: number = 0;
  private maxRetries: number = 5;
  private baseRetryDelay: number = 1000; // 1 second

  setOnline(online: boolean) {
    this.isOnline = online;
    mockCloudAPI.setOnline(online);
  }

  getOnlineStatus(): boolean {
    return this.isOnline;
  }

  /**
   * Exponential backoff retry delay
   */
  private getRetryDelay(): number {
    return this.baseRetryDelay * Math.pow(2, this.retryCount);
  }

  /**
   * Apply a single operation locally
   */
  private async applyOperationLocally(op: Operation): Promise<void> {
    if (op.kind === 'create') {
      const event: CareEvent = {
        id: op.entityId,
        caregiverId: op.actorId,
        type: (op.patch?.type as any) || 'feed',
        startISO: op.patch?.startISO || nowISO(),
        endISO: op.patch?.endISO,
        notes: op.patch?.notes,
        version: 1,
        updatedAtISO: op.tsISO,
        lastModifiedBy: op.actorId,
        deleted: false,
      };
      await insertEvent(event);
    } else if (op.kind === 'update') {
      const existing = await getAllEvents(true);
      const event = existing.find(e => e.id === op.entityId);
      if (event) {
        await updateEvent({
          id: op.entityId,
          ...op.patch,
          version: event.version + 1,
          updatedAtISO: op.tsISO,
          lastModifiedBy: op.actorId,
        });
      }
    } else if (op.kind === 'delete') {
      const existing = await getAllEvents(true);
      const event = existing.find(e => e.id === op.entityId);
      if (event) {
        await updateEvent({
          id: op.entityId,
          deleted: true,
          version: event.version + 1,
          updatedAtISO: op.tsISO,
          lastModifiedBy: op.actorId,
        });
      }
    }
  }

  /**
   * Sync with server: send pending ops and merge server state
   */
  async sync(caregiverId?: string): Promise<SyncResult> {
    if (!this.isOnline || this.isSyncing) {
      return {
        success: false,
        syncedOps: 0,
        rejectedOps: 0,
        conflicts: 0,
        error: this.isSyncing ? 'Sync already in progress' : 'Offline',
      };
    }

    this.isSyncing = true;
    this.retryCount = 0;

    try {
      logger.sync('Starting sync...');
      // Get pending operations for current caregiver only
      const pendingOps = caregiverId 
        ? await getPendingOperations(caregiverId)
        : await getPendingOperations();
      
      logger.sync(`Found ${pendingOps.length} pending operations${caregiverId ? ` for caregiver ${caregiverId}` : ''}`);
      if (pendingOps.length === 0) {
        // No pending ops, but still check for server updates
        const serverState = await getServerState();
        const serverVersion = await mockCloudAPI.getServerVersion();
        
        if (serverState && serverVersion > serverState.lastServerVersion) {
          // Server has updates, fetch and merge
          const serverEvents = await mockCloudAPI.getEvents();
          // IMPORTANT: Reconstruct local optimistic versions from unsynced operations
          const dbEvents = await getAllEvents(true);
          const allPendingOps = await getPendingOperations();
          const currentCaregiverOps = allPendingOps.filter(op => 
            op.actorId === caregiverId && !op.synced
          );
          
          // Reconstruct optimistic events from unsynced operations
          const localEvents = dbEvents.map(event => {
            const eventOps = currentCaregiverOps.filter(op => op.entityId === event.id);
            if (eventOps.length === 0) return event;
            
            // Reconstruct optimistic event by applying unsynced operations
            // IMPORTANT: Start from baseVersion of first operation, not DB version
            // This prevents double-incrementing (DB already has optimistic update)
            const sortedOps = eventOps.sort((a, b) => 
              new Date(a.tsISO).getTime() - new Date(b.tsISO).getTime()
            );
            
            // Start from baseVersion of first operation (before any unsynced updates)
            const firstOp = sortedOps[0];
            let optimisticEvent = { 
              ...event,
              version: firstOp.baseVersion || event.version
            };
            
            // Apply operations in order (oldest first)
            for (const op of sortedOps) {
              if (op.kind === 'update') {
                optimisticEvent = {
                  ...optimisticEvent,
                  ...op.patch,
                  version: optimisticEvent.version + 1,
                  updatedAtISO: op.tsISO,
                  lastModifiedBy: op.actorId,
                };
              } else if (op.kind === 'delete') {
                optimisticEvent = {
                  ...optimisticEvent,
                  deleted: true,
                  version: optimisticEvent.version + 1,
                  updatedAtISO: op.tsISO,
                  lastModifiedBy: op.actorId,
                };
              }
            }
            
            return optimisticEvent;
          });
          
          let conflicts = 0;
          for (const serverEvent of serverEvents) {
            const localEvent = localEvents.find(e => e.id === serverEvent.id);
            if (localEvent) {
              const { merged, wasMerged, conflicts: conflictDetails } = mergeEvents(localEvent, serverEvent);
              if (wasMerged) {
                conflicts++;
                logger.conflict(`Conflict resolved for event ${serverEvent.id}`, conflictDetails);
              }
              await insertEvent(merged);
            } else {
              await insertEvent(serverEvent);
            }
          }
          
          await updateServerState(serverVersion);
          logger.sync(`Sync completed: 0 ops synced, ${conflicts} conflicts resolved`);
          
          this.isSyncing = false;
          return {
            success: true,
            syncedOps: 0,
            rejectedOps: 0,
            conflicts,
          };
        }
        
        this.isSyncing = false;
        return {
          success: true,
          syncedOps: 0,
          rejectedOps: 0,
          conflicts: 0,
        };
      }

      // Get current server state
      const serverState = await getServerState();
      const clientBaseVersion = serverState?.lastServerVersion || 0;
      logger.sync(`Client base version: ${clientBaseVersion}, Server version: ${await mockCloudAPI.getServerVersion()}`);

      // Send operations to server
      const syncResult = await mockCloudAPI.syncOperations(pendingOps, clientBaseVersion);
      logger.sync(`Sync result: ${syncResult.appliedOps.length} applied, ${syncResult.rejectedOps.length} rejected, server version: ${syncResult.serverVersion}`);

      // Handle rejected ops (stale base version)
      if (syncResult.rejectedOps.length > 0 && syncResult.rejectedOps.length === pendingOps.length) {
        logger.sync(`All ${syncResult.rejectedOps.length} operations rejected - likely stale base version`);
        // All rejected - likely stale base version, fetch server state and merge
        // IMPORTANT: Reconstruct local optimistic versions from unsynced operations
        // to ensure conflict resolution works correctly
        const dbEvents = await getAllEvents(true);
        const allPendingOps = await getPendingOperations();
        const currentCaregiverOps = allPendingOps.filter(op => 
          op.actorId === caregiverId && !op.synced
        );
        
        // Reconstruct optimistic events from unsynced operations
        const localEvents = dbEvents.map(event => {
          const eventOps = currentCaregiverOps.filter(op => op.entityId === event.id);
          if (eventOps.length === 0) return event;
          
          // Reconstruct optimistic event by applying unsynced operations
          // IMPORTANT: Start from baseVersion of first operation, not DB version
          // This prevents double-incrementing (DB already has optimistic update)
          const sortedOps = eventOps.sort((a, b) => 
            new Date(a.tsISO).getTime() - new Date(b.tsISO).getTime()
          );
          
          // Start from baseVersion of first operation (before any unsynced updates)
          const firstOp = sortedOps[0];
          let optimisticEvent = { 
            ...event,
            version: firstOp.baseVersion || event.version
          };
          
          // Apply operations in order (oldest first)
          for (const op of sortedOps) {
            if (op.kind === 'update') {
              optimisticEvent = {
                ...optimisticEvent,
                ...op.patch,
                version: optimisticEvent.version + 1,
                updatedAtISO: op.tsISO,
                lastModifiedBy: op.actorId,
              };
            } else if (op.kind === 'delete') {
              optimisticEvent = {
                ...optimisticEvent,
                deleted: true,
                version: optimisticEvent.version + 1,
                updatedAtISO: op.tsISO,
                lastModifiedBy: op.actorId,
              };
            }
          }
          
          return optimisticEvent;
        });
        
        let conflicts = 0;

        // Track which events had conflicts and which version won
        const conflictResults = new Map<string, { merged: CareEvent; localWon: boolean }>();
        
        for (const serverEvent of syncResult.serverEvents) {
          const localEvent = localEvents.find(e => e.id === serverEvent.id);
          if (localEvent) {
            const { merged, wasMerged, conflicts: conflictDetails } = mergeEvents(localEvent, serverEvent);
            if (wasMerged) {
              conflicts++;
              logger.conflict(`Conflict resolved for event ${serverEvent.id}`, conflictDetails);
              // Track if local version won the conflict
              const localWon = merged.version === localEvent.version && 
                               merged.lastModifiedBy === localEvent.lastModifiedBy;
              conflictResults.set(serverEvent.id, { merged, localWon });
            }
            await insertEvent(merged);
          } else {
            await insertEvent(serverEvent);
          }
        }

        // Re-apply local operations that were rejected
        // BUT: Skip if conflict resolution already gave us the local version
        for (const op of pendingOps) {
          if (syncResult.rejectedOps.includes(op.opId)) {
            // Check if operation was already applied by server
            const serverEvent = syncResult.serverEvents.find(e => e.id === op.entityId);
            if (serverEvent && serverEvent.lastModifiedBy === op.actorId) {
              // Server already applied this operation, just mark as synced
              await markOperationSynced(op.opId);
              logger.operation(`Rejected operation ${op.opId} was already applied by server, marking as synced`);
            } else {
              // Check if conflict resolution happened for this event
              const conflictResult = conflictResults.get(op.entityId);
              if (conflictResult) {
                // Conflict resolution already happened - merged result is already saved
                // Don't re-apply operation as it would overwrite the merged result
                await markOperationSynced(op.opId);
                if (conflictResult.localWon) {
                  logger.operation(`Rejected operation ${op.opId} already reflected in conflict resolution (local won), marking as synced`);
                } else {
                  logger.operation(`Rejected operation ${op.opId} already reflected in conflict resolution (remote won), marking as synced`);
                }
              } else {
                // No conflict resolution - re-apply locally with new base version
                await this.applyOperationLocally(op);
                await markOperationSynced(op.opId);
                logger.operation(`Rejected operation ${op.opId} re-applied locally and marked as synced`);
              }
            }
          }
        }

        await updateServerState(syncResult.serverVersion);
        logger.sync(`Sync completed: ${syncResult.appliedOps.length} ops synced, ${syncResult.rejectedOps.length} rejected (re-applied locally), ${conflicts} conflicts`);
        this.isSyncing = false;
        this.retryCount = 0;

        return {
          success: true,
          syncedOps: syncResult.appliedOps.length,
          rejectedOps: syncResult.rejectedOps.length,
          conflicts,
        };
      }

      // Mark applied operations as synced
      for (const opId of syncResult.appliedOps) {
        await markOperationSynced(opId);
        logger.operation(`Operation ${opId} marked as synced`);
      }

      // Handle partially rejected operations (some applied, some rejected)
      if (syncResult.rejectedOps.length > 0) {
        logger.sync(`Handling ${syncResult.rejectedOps.length} rejected operations (partial rejection)`);
        for (const op of pendingOps) {
          if (syncResult.rejectedOps.includes(op.opId)) {
            // Check if operation was already applied by server (might have been applied by another op)
            const serverEvent = syncResult.serverEvents.find(e => e.id === op.entityId);
            if (serverEvent && serverEvent.lastModifiedBy === op.actorId) {
              // Server already applied this operation, mark as synced
              await markOperationSynced(op.opId);
              logger.operation(`Rejected operation ${op.opId} was already applied by server, marking as synced`);
            } else {
              // Operation was truly rejected, re-apply locally
              await this.applyOperationLocally(op);
              await markOperationSynced(op.opId);
              logger.operation(`Rejected operation ${op.opId} re-applied locally and marked as synced`);
            }
          }
        }
      }

      // Merge server events with local
      // IMPORTANT: Reconstruct local optimistic versions from unsynced operations
      // to ensure conflict resolution works correctly
      const dbEvents = await getAllEvents(true);
      const allPendingOps = await getPendingOperations();
      const currentCaregiverOps = allPendingOps.filter(op => 
        op.actorId === caregiverId && !op.synced
      );
      
      // Reconstruct optimistic events from unsynced operations
      const localEvents = dbEvents.map(event => {
        const eventOps = currentCaregiverOps.filter(op => op.entityId === event.id);
        if (eventOps.length === 0) return event;
        
        // Reconstruct optimistic event by applying unsynced operations
        let optimisticEvent = { ...event };
        const sortedOps = eventOps.sort((a, b) => 
          new Date(a.tsISO).getTime() - new Date(b.tsISO).getTime()
        );
        
        for (const op of sortedOps) {
          if (op.kind === 'update') {
            optimisticEvent = {
              ...optimisticEvent,
              ...op.patch,
              version: optimisticEvent.version + 1,
              updatedAtISO: op.tsISO,
              lastModifiedBy: op.actorId,
            };
          } else if (op.kind === 'delete') {
            optimisticEvent = {
              ...optimisticEvent,
              deleted: true,
              version: optimisticEvent.version + 1,
              updatedAtISO: op.tsISO,
              lastModifiedBy: op.actorId,
            };
          }
        }
        
        return optimisticEvent;
      });
      
      let conflicts = 0;

      for (const serverEvent of syncResult.serverEvents) {
        const localEvent = localEvents.find(e => e.id === serverEvent.id);
        if (localEvent) {
          const { merged, wasMerged, conflicts: conflictDetails } = mergeEvents(localEvent, serverEvent);
          if (wasMerged) {
            conflicts++;
            logger.conflict(`Conflict resolved for event ${serverEvent.id}`, conflictDetails);
          }
          await insertEvent(merged);
        } else {
          await insertEvent(serverEvent);
        }
      }

      // Update server state version
      await updateServerState(syncResult.serverVersion);
      logger.sync(`Sync completed: ${syncResult.appliedOps.length} ops synced, ${syncResult.rejectedOps.length} rejected, ${conflicts} conflicts`);

      this.isSyncing = false;
      this.retryCount = 0;

      return {
        success: true,
        syncedOps: syncResult.appliedOps.length,
        rejectedOps: syncResult.rejectedOps.length,
        conflicts,
      };
    } catch (error: any) {
      this.retryCount++;
      logger.error('SYNC', `Sync error (retry ${this.retryCount}/${this.maxRetries}): ${error.message}`, error);
      
      if (this.retryCount < this.maxRetries) {
        // Retry with exponential backoff
        const delay = this.getRetryDelay();
        logger.sync(`Retrying sync in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
        this.isSyncing = false;
        return this.sync();
      }

      this.isSyncing = false;
      logger.error('SYNC', 'Sync failed after max retries', error);
      return {
        success: false,
        syncedOps: 0,
        rejectedOps: 0,
        conflicts: 0,
        error: error.message || 'Sync failed',
      };
    }
  }

  /**
   * Get sync status
   */
  async getPendingOpCount(caregiverId?: string): Promise<number> {
    const ops = caregiverId 
      ? await getPendingOperations(caregiverId)
      : await getPendingOperations();
    return ops.length;
  }

  isCurrentlySyncing(): boolean {
    return this.isSyncing;
  }
}

export const syncEngine = new SyncEngine();

