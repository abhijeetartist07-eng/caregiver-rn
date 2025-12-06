export type EventType = 'feed' | 'diaper' | 'sleep';

export interface Caregiver {
  id: string;
  name: string;
  deviceId: string;
}

export interface CareEvent {
  id: string;
  caregiverId: string;
  type: EventType;
  startISO: string;
  endISO?: string;
  notes?: string;
  version: number;
  updatedAtISO: string;
  lastModifiedBy: string;
  deleted?: boolean;
}

export interface Operation {
  opId: string;
  tsISO: string;
  actorId: string;
  kind: 'create' | 'update' | 'delete';
  entityId: string;
  patch?: Partial<CareEvent>;
  baseVersion?: number;
  synced?: boolean; // Database-only field, indicates if operation has been synced to server
}

export interface ServerState {
  id: string;
  lastServerVersion: number;
  updatedAtISO: string;
}

export interface ConflictResolution {
  field: string;
  winner: string;
  reason: string;
  localValue?: any;
  remoteValue?: any;
}

