import type { CareEvent, Operation, Caregiver } from '../../models/types';
import { v4 as uuidv4 } from 'uuid';
import dayjs from 'dayjs';

export const createMockCaregiver = (name: string, deviceId?: string): Caregiver => ({
  id: uuidv4(),
  name,
  deviceId: deviceId || `device_${uuidv4()}`,
});

export const createMockEvent = (
  type: 'feed' | 'diaper' | 'sleep' = 'feed',
  overrides?: Partial<CareEvent>
): CareEvent => ({
  id: uuidv4(),
  caregiverId: uuidv4(),
  type,
  startISO: dayjs().toISOString(),
  endISO: undefined,
  notes: undefined,
  version: 1,
  updatedAtISO: dayjs().toISOString(),
  lastModifiedBy: uuidv4(),
  deleted: false,
  ...overrides,
});

export const createMockOperation = (
  kind: 'create' | 'update' | 'delete',
  entityId: string,
  actorId: string,
  overrides?: Partial<Operation>
): Operation => ({
  opId: uuidv4(),
  tsISO: dayjs().toISOString(),
  actorId,
  kind,
  entityId,
  patch: kind === 'create' || kind === 'update' ? {} : undefined,
  baseVersion: kind === 'update' ? 1 : undefined,
  ...overrides,
});

export const waitFor = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const createEvents = (count: number, type: 'feed' | 'diaper' | 'sleep' = 'feed'): CareEvent[] => {
  return Array.from({ length: count }, (_, i) =>
    createMockEvent(type, {
      notes: `Event ${i + 1}`,
      startISO: dayjs().subtract(i, 'hour').toISOString(),
    })
  );
};

export const createOperations = (count: number, entityId: string, actorId: string): Operation[] => {
  return Array.from({ length: count }, (_, i) =>
    createMockOperation('update', entityId, actorId, {
      tsISO: dayjs().subtract(i, 'minute').toISOString(),
    })
  );
};

