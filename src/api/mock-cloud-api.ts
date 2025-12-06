import type { CareEvent, Operation } from '../models/types';
import { v4 as uuidv4 } from 'uuid';
import dayjs from 'dayjs';

/**
 * Mock Cloud API that simulates a remote server
 * Stores state in memory and simulates network delays
 */
export class MockCloudAPI {
  private events: Map<string, CareEvent> = new Map();
  private operations: Map<string, Operation> = new Map();
  private serverVersion: number = 0;
  private isOnline: boolean = true;
  private networkDelay: number = 100; // ms

  setOnline(online: boolean) {
    this.isOnline = online;
  }

  setNetworkDelay(delay: number) {
    this.networkDelay = delay;
  }

  private async simulateNetwork(): Promise<void> {
    if (!this.isOnline) {
      throw new Error('Network offline');
    }
    await new Promise(resolve => setTimeout(resolve, this.networkDelay));
  }

  /**
   * Get all events from server
   */
  async getEvents(): Promise<CareEvent[]> {
    await this.simulateNetwork();
    return Array.from(this.events.values()).filter(e => !e.deleted);
  }

  /**
   * Get a single event by ID
   */
  async getEvent(id: string): Promise<CareEvent | null> {
    await this.simulateNetwork();
    return this.events.get(id) || null;
  }

  /**
   * Create or update an event
   */
  async upsertEvent(event: CareEvent): Promise<CareEvent> {
    await this.simulateNetwork();
    
    const existing = this.events.get(event.id);
    if (existing) {
      // Update
      const updated: CareEvent = {
        ...event,
        version: existing.version + 1,
        updatedAtISO: dayjs().toISOString(),
      };
      this.events.set(event.id, updated);
      this.serverVersion++;
      return updated;
    } else {
      // Create
      const created: CareEvent = {
        ...event,
        version: 1,
        updatedAtISO: dayjs().toISOString(),
      };
      this.events.set(event.id, created);
      this.serverVersion++;
      return created;
    }
  }

  /**
   * Delete an event (soft delete)
   */
  async deleteEvent(id: string): Promise<void> {
    await this.simulateNetwork();
    const event = this.events.get(id);
    if (event) {
      const deleted: CareEvent = {
        ...event,
        deleted: true,
        version: event.version + 1,
        updatedAtISO: dayjs().toISOString(),
      };
      this.events.set(id, deleted);
      this.serverVersion++;
    }
  }

  /**
   * Sync operations: apply operations and return server state
   */
  async syncOperations(
    operations: Operation[],
    clientBaseVersion: number
  ): Promise<{
    appliedOps: string[];
    rejectedOps: string[];
    serverEvents: CareEvent[];
    serverVersion: number;
  }> {
    await this.simulateNetwork();

    const appliedOps: string[] = [];
    const rejectedOps: string[] = [];
    const seenOpIds = new Set<string>();

    // Deduplicate by opId
    const uniqueOps = operations.filter(op => {
      if (seenOpIds.has(op.opId)) {
        return false;
      }
      seenOpIds.add(op.opId);
      return true;
    });

    // Check base version - if client is stale (behind server), reject all ops
    // This forces client to fetch latest server state first
    if (clientBaseVersion < this.serverVersion) {
      // Client is stale, reject all ops to force state sync
      console.log(`[MOCK_API] Rejecting all ops: clientBaseVersion (${clientBaseVersion}) < serverVersion (${this.serverVersion})`);
      return {
        appliedOps: [],
        rejectedOps: uniqueOps.map(op => op.opId),
        serverEvents: Array.from(this.events.values()),
        serverVersion: this.serverVersion,
      };
    }

    // Apply operations
    for (const op of uniqueOps) {
      try {
        console.log(`[MOCK_API] Processing operation: ${op.opId}, kind: ${op.kind}, entityId: ${op.entityId}`);
        if (op.kind === 'create') {
          const event: CareEvent = {
            id: op.entityId,
            caregiverId: op.actorId,
            type: op.patch?.type || 'feed',
            startISO: op.patch?.startISO || dayjs().toISOString(),
            endISO: op.patch?.endISO,
            notes: op.patch?.notes,
            version: 1,
            updatedAtISO: op.tsISO,
            lastModifiedBy: op.actorId,
            deleted: false,
          };
          this.events.set(event.id, event);
          this.serverVersion++;
          appliedOps.push(op.opId);
        } else if (op.kind === 'update') {
          const existing = this.events.get(op.entityId);
          if (existing) {
            // Validate baseVersion if provided
            if (op.baseVersion !== undefined && op.baseVersion !== existing.version) {
              // Stale base version - operation is based on outdated event version
              console.log(`[MOCK_API] Rejecting update op ${op.opId}: baseVersion (${op.baseVersion}) != existing.version (${existing.version})`);
              rejectedOps.push(op.opId);
            } else {
              const updated: CareEvent = {
                ...existing,
                ...op.patch,
                version: existing.version + 1,
                updatedAtISO: op.tsISO,
                lastModifiedBy: op.actorId,
              };
              this.events.set(op.entityId, updated);
              this.serverVersion++;
              appliedOps.push(op.opId);
            }
          } else {
            console.log(`[MOCK_API] Rejecting update op ${op.opId}: event not found`);
            rejectedOps.push(op.opId);
          }
        } else if (op.kind === 'delete') {
          const existing = this.events.get(op.entityId);
          if (existing) {
            // Validate baseVersion if provided
            if (op.baseVersion !== undefined && op.baseVersion !== existing.version) {
              // Stale base version - operation is based on outdated event version
              console.log(`[MOCK_API] Rejecting delete op ${op.opId}: baseVersion (${op.baseVersion}) != existing.version (${existing.version})`);
              rejectedOps.push(op.opId);
            } else {
              const deleted: CareEvent = {
                ...existing,
                deleted: true,
                version: existing.version + 1,
                updatedAtISO: op.tsISO,
                lastModifiedBy: op.actorId,
              };
              this.events.set(op.entityId, deleted);
              this.serverVersion++;
              appliedOps.push(op.opId);
            }
          } else {
            console.log(`[MOCK_API] Rejecting delete op ${op.opId}: event not found`);
            rejectedOps.push(op.opId);
          }
        }
      } catch (error) {
        console.log(`[MOCK_API] Error processing op ${op.opId}:`, error);
        rejectedOps.push(op.opId);
      }
    }

    return {
      appliedOps,
      rejectedOps,
      serverEvents: Array.from(this.events.values()),
      serverVersion: this.serverVersion,
    };
  }

  /**
   * Get current server version
   */
  async getServerVersion(): Promise<number> {
    await this.simulateNetwork();
    return this.serverVersion;
  }

  /**
   * Reset server state (for testing)
   */
  reset() {
    this.events.clear();
    this.operations.clear();
    this.serverVersion = 0;
  }
}

export const mockCloudAPI = new MockCloudAPI();

