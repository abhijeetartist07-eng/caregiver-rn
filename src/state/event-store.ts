import { create } from 'zustand';
import type { CareEvent, EventType, Operation } from '../models/types';
import {
  getAllEvents,
  insertEvent,
  updateEvent,
  deleteEventSoft,
  getEvent,
} from '../db/database';
import { insertOperation } from '../db/database';
import { syncEngine } from '../sync/sync-engine';
import { nowISO } from '../utils/time';
import { v4 as uuidv4 } from 'uuid';
import { useCaregiverStore } from './caregiver-store';
import { logger } from '../utils/logger';

interface EventState {
  events: CareEvent[];
  isLoading: boolean;
  loadEvents: () => Promise<void>;
  createEvent: (type: EventType, startISO: string, endISO?: string, notes?: string) => Promise<CareEvent>;
  updateEvent: (id: string, updates: Partial<CareEvent>) => Promise<void>;
  deleteEvent: (id: string) => Promise<void>;
  getEventById: (id: string) => Promise<CareEvent | null>;
  sync: () => Promise<void>;
}

export const useEventStore = create<EventState>((set, get) => ({
  events: [],
  isLoading: false,

  loadEvents: async () => {
    set({ isLoading: true });
    try {
      logger.db('Loading events from database...');
      const currentCaregiver = useCaregiverStore.getState().currentCaregiver;
      const caregiverStore = useCaregiverStore.getState();
      const isCurrentCaregiverOffline = currentCaregiver 
        ? (caregiverStore.caregiverOfflineState[currentCaregiver.id] || false)
        : false;
      
      // Get all events from local DB (including deleted ones to check for unsynced delete operations)
      const allEventsIncludingDeleted = await getAllEvents(true);
      
      // Get all pending operations to check for unsynced updates
      const { getPendingOperations } = await import('../db/database');
      const allPendingOps = await getPendingOperations();
      
      // Filter out events that are deleted AND have no unsynced delete operations from other caregivers
      // If an event is deleted but has unsynced delete from other caregiver, we'll fetch from server
      const allEvents = allEventsIncludingDeleted.filter(event => {
        // If event is not deleted, always include
        if (!event.deleted) return true;
        
        // If event is deleted, check if there's an unsynced delete operation from OTHER caregiver
        const otherCaregiverDeleteOps = allPendingOps.filter(
          op => op.entityId === event.id &&
                op.actorId !== currentCaregiver?.id &&
                op.kind === 'delete' &&
                !op.synced
        );
        
        // If there's an unsynced delete from other caregiver, include it (we'll fetch server version)
        if (otherCaregiverDeleteOps.length > 0) return true;
        
        // If event is deleted and no unsynced delete from others, exclude it
        return false;
      });
      
      // If current caregiver is offline, reconstruct optimistic events from unsynced operations
      // This ensures they see their own unsynced updates, not server state merged by other caregivers
      if (isCurrentCaregiverOffline) {
        const currentCaregiverOps = allPendingOps.filter(
          op => op.actorId === currentCaregiver?.id && !op.synced
        );
        
        // If current caregiver has unsynced operations, reconstruct optimistic events
        if (currentCaregiverOps.length > 0) {
          const optimisticEvents = allEvents.map(event => {
            // Find unsynced operations for this event from current caregiver
            const eventOps = currentCaregiverOps.filter(op => op.entityId === event.id);
            
            if (eventOps.length > 0) {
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
              
              logger.db(`Reconstructed optimistic event ${event.id} (offline mode, ${eventOps.length} unsynced ops, baseVersion: ${firstOp.baseVersion})`);
              return optimisticEvent;
            }
            
            return event;
          });
          
          logger.db(`Loaded ${optimisticEvents.length} events (offline mode - showing optimistic version from unsynced ops)`);
          set({ events: optimisticEvents, isLoading: false });
          return;
        }
        
        // No unsynced operations, show local DB events
        logger.db(`Loaded ${allEvents.length} events (offline mode - no unsynced ops)`);
        set({ events: allEvents, isLoading: false });
        return;
      }
      
      // Current caregiver is online - check for unsynced operations from OTHER caregivers
      const hasOtherCaregiverOps = allPendingOps.some(
        op => op.actorId !== currentCaregiver?.id && !op.synced
      );
      
      // If there are unsynced updates from other caregivers, fetch server state
      // to show the correct version (not the optimistic update)
      if (hasOtherCaregiverOps && syncEngine.getOnlineStatus()) {
        try {
          const { mockCloudAPI } = await import('../api/mock-cloud-api');
          const serverEvents = await mockCloudAPI.getEvents();
          
          // Merge: use server version for events with unsynced updates from other caregivers
          // BUT: if current caregiver has their own unsynced ops for this event, show local version
          const events = allEvents.map(event => {
            const otherCaregiverOps = allPendingOps.filter(
              op => op.entityId === event.id && 
                     op.actorId !== currentCaregiver?.id &&
                     !op.synced
            );
            
            const currentCaregiverOps = allPendingOps.filter(
              op => op.entityId === event.id && 
                     op.actorId === currentCaregiver?.id &&
                     !op.synced
            );
            
            // If current caregiver has unsynced ops for this event, show local optimistic version
            if (currentCaregiverOps.length > 0) {
              logger.db(`Using local optimistic version for event ${event.id} (current caregiver has unsynced updates)`);
              return event;
            }
            
            // If other caregivers have unsynced ops, show server version
            if (otherCaregiverOps.length > 0) {
              const serverEvent = serverEvents.find(e => e.id === event.id);
              if (serverEvent) {
                logger.db(`Using server version for event ${event.id} (unsynced update from other caregiver)`);
                return serverEvent;
              }
            }
            
            return event;
          });
          
          // Also include events from server that are deleted in local DB but have unsynced delete from other caregiver
          // These events should be shown because the delete hasn't synced yet
          for (const serverEvent of serverEvents) {
            const existsInLocal = events.find(e => e.id === serverEvent.id);
            if (!existsInLocal) {
              // Check if this event was deleted locally but has unsynced delete from other caregiver
              const localDeletedEvent = allEventsIncludingDeleted.find(e => e.id === serverEvent.id && e.deleted);
              const otherCaregiverDeleteOps = allPendingOps.filter(
                op => op.entityId === serverEvent.id &&
                      op.actorId !== currentCaregiver?.id &&
                      op.kind === 'delete' &&
                      !op.synced
              );
              
              if (localDeletedEvent && otherCaregiverDeleteOps.length > 0) {
                // Event was deleted locally by other caregiver, but delete is unsynced
                // Show server version (event still exists on server)
                logger.db(`Including server event ${serverEvent.id} (deleted locally by other caregiver, but delete unsynced)`);
                events.push(serverEvent);
              }
            }
          }
          
          logger.db(`Loaded ${events.length} events (with server state for unsynced updates)`);
          set({ events, isLoading: false });
          return;
        } catch (error) {
          logger.error('EVENT', 'Failed to fetch server events, using local', error);
          // Fall through to use local events
        }
      }
      
      // Default: use local events (no unsynced updates from others, or offline)
      logger.db(`Loaded ${allEvents.length} events`);
      set({ events: allEvents, isLoading: false });
    } catch (error) {
      logger.error('EVENT', 'Failed to load events', error);
      set({ events: [], isLoading: false });
    }
  },

  createEvent: async (type: EventType, startISO: string, endISO?: string, notes?: string) => {
    const caregiver = useCaregiverStore.getState().currentCaregiver;
    if (!caregiver) {
      throw new Error('No caregiver selected');
    }

    const eventId = uuidv4();
    const opId = uuidv4();
    const now = nowISO();

    logger.event(`Creating event: ${type}`, { eventId, caregiverId: caregiver.id });

    // Optimistic UI: create event immediately
    const newEvent: CareEvent = {
      id: eventId,
      caregiverId: caregiver.id,
      type,
      startISO,
      endISO,
      notes,
      version: 1,
      updatedAtISO: now,
      lastModifiedBy: caregiver.id,
      deleted: false,
    };

    // Insert into local DB
    await insertEvent(newEvent);
    logger.db(`Event inserted into local DB: ${eventId}`);

    // Create operation
    const operation: Operation = {
      opId,
      tsISO: now,
      actorId: caregiver.id,
      kind: 'create',
      entityId: eventId,
      patch: {
        type,
        startISO,
        endISO,
        notes,
      },
    };

    await insertOperation(operation);
    logger.operation(`Operation queued: ${opId} (create)`, { opId, entityId: eventId });

    // Update local state
    set(state => ({
      events: [newEvent, ...state.events],
    }));

    // Try to sync (sync engine will skip if offline)
    await get().sync();

    return newEvent;
  },

  updateEvent: async (id: string, updates: Partial<CareEvent>) => {
    const caregiver = useCaregiverStore.getState().currentCaregiver;
    if (!caregiver) {
      throw new Error('No caregiver selected');
    }

    // Use getEventById to get the correct version (server version if unsynced from others)
    const existing = await get().getEventById(id);
    if (!existing) {
      throw new Error('Event not found');
    }

    const opId = uuidv4();
    const now = nowISO();

    // Optimistic UI: update immediately
    const updated: CareEvent = {
      ...existing,
      ...updates,
      version: existing.version + 1,
      updatedAtISO: now,
      lastModifiedBy: caregiver.id,
    };

    await updateEvent(updated);

    // Create operation
    const operation: Operation = {
      opId,
      tsISO: now,
      actorId: caregiver.id,
      kind: 'update',
      entityId: id,
      patch: updates,
      baseVersion: existing.version,
    };

    await insertOperation(operation);

    // Update local state
    set(state => ({
      events: state.events.map(e => e.id === id ? updated : e),
    }));

    // Try to sync
    await get().sync();
  },

  deleteEvent: async (id: string) => {
    const caregiver = useCaregiverStore.getState().currentCaregiver;
    if (!caregiver) {
      throw new Error('No caregiver selected');
    }

    // Use getEventById to get the correct version (server version if unsynced from others)
    const existing = await get().getEventById(id);
    if (!existing) {
      throw new Error('Event not found');
    }

    const opId = uuidv4();
    const now = nowISO();

    // Optimistic UI: soft delete immediately
    await deleteEventSoft(id);

    // Create operation
    const operation: Operation = {
      opId,
      tsISO: now,
      actorId: caregiver.id,
      kind: 'delete',
      entityId: id,
      baseVersion: existing.version,
    };

    await insertOperation(operation);

    // Update local state
    set(state => ({
      events: state.events.filter(e => e.id !== id),
    }));

    // Try to sync
    await get().sync();
  },

  getEventById: async (id: string) => {
    const currentCaregiver = useCaregiverStore.getState().currentCaregiver;
    const caregiverStore = useCaregiverStore.getState();
    const isCurrentCaregiverOffline = currentCaregiver 
      ? (caregiverStore.caregiverOfflineState[currentCaregiver.id] || false)
      : false;
    
    // Get event from local DB
    const localEvent = await getEvent(id);
    if (!localEvent) return null;
    
    // If current caregiver is offline, reconstruct optimistic event from unsynced operations
    // This ensures they see their own unsynced updates, not server state merged by other caregivers
    if (isCurrentCaregiverOffline) {
      const { getPendingOperations } = await import('../db/database');
      const allPendingOps = await getPendingOperations();
      const currentCaregiverOps = allPendingOps.filter(
        op => op.entityId === id && 
               op.actorId === currentCaregiver?.id &&
               !op.synced
      );
      
      if (currentCaregiverOps.length > 0) {
        // Reconstruct optimistic event by applying unsynced operations
        // IMPORTANT: Start from baseVersion of first operation, not DB version
        // This prevents double-incrementing (DB already has optimistic update)
        const sortedOps = currentCaregiverOps.sort((a, b) => 
          new Date(a.tsISO).getTime() - new Date(b.tsISO).getTime()
        );
        
        // Start from baseVersion of first operation (before any unsynced updates)
        const firstOp = sortedOps[0];
        let optimisticEvent = { 
          ...localEvent,
          version: firstOp.baseVersion || localEvent.version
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
        
        logger.db(`Reconstructed optimistic event ${id} in getEventById (offline mode, ${currentCaregiverOps.length} unsynced ops, baseVersion: ${firstOp.baseVersion})`);
        return optimisticEvent;
      }
      
      logger.db(`Using local DB version for event ${id} in getEventById (offline mode, no unsynced ops)`);
      return localEvent;
    }
    
    // Current caregiver is online - check for unsynced operations
    const { getPendingOperations } = await import('../db/database');
    const allPendingOps = await getPendingOperations();
    
    const otherCaregiverOps = allPendingOps.filter(
      op => op.entityId === id && 
             op.actorId !== currentCaregiver?.id &&
             !op.synced
    );
    
    const currentCaregiverOps = allPendingOps.filter(
      op => op.entityId === id && 
             op.actorId === currentCaregiver?.id &&
             !op.synced
    );
    
    // If current caregiver has unsynced ops for this event, show local optimistic version
    if (currentCaregiverOps.length > 0) {
      logger.db(`Using local optimistic version for event ${id} in getEventById (current caregiver has unsynced updates)`);
      return localEvent;
    }
    
    // If other caregivers have unsynced ops, fetch server version
    if (otherCaregiverOps.length > 0 && syncEngine.getOnlineStatus()) {
      try {
        const { mockCloudAPI } = await import('../api/mock-cloud-api');
        const serverEvent = await mockCloudAPI.getEvent(id);
        if (serverEvent) {
          logger.db(`Using server version for event ${id} in getEventById (unsynced update from other caregiver)`);
          return serverEvent;
        }
      } catch (error) {
        logger.error('EVENT', 'Failed to fetch server event, using local', error);
      }
    }
    
    return localEvent;
  },

  sync: async () => {
    try {
      const caregiver = useCaregiverStore.getState().currentCaregiver;
      await syncEngine.sync(caregiver?.id);
      // Reload events after sync
      await get().loadEvents();
    } catch (error) {
      console.error('Sync failed:', error);
    }
  },
}));

