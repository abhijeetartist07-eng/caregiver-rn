/**
 * Test 2: Sync → No Duplicates (opId de-dup)
 */
import { syncEngine } from '../../sync/sync-engine';
import { mockCloudAPI } from '../../api/mock-cloud-api';
import { getPendingOperations, markOperationSynced } from '../../db/database';
import { createMockOperation } from '../utils/test-helpers';
import { insertOperation } from '../../db/database';

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getPendingOperations: jest.fn(),
  markOperationSynced: jest.fn(),
  insertOperation: jest.fn(),
  getServerState: jest.fn(() => Promise.resolve({ lastServerVersion: 0, updatedAtISO: new Date().toISOString() })),
  updateServerState: jest.fn(),
  getAllEvents: jest.fn(() => Promise.resolve([])),
  insertEvent: jest.fn(),
}));

// Mock the API
jest.mock('../../api/mock-cloud-api', () => {
  const actual = jest.requireActual('../../api/mock-cloud-api');
  return {
    ...actual,
    mockCloudAPI: {
      ...actual.mockCloudAPI,
      syncOperations: jest.fn(),
      reset: jest.fn(),
      setOnline: jest.fn(),
      getServerVersion: jest.fn(() => Promise.resolve(0)),
      getEvents: jest.fn(() => Promise.resolve([])),
    },
  };
});

describe('Test 2: Sync → No Duplicates (opId de-dup)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const { mockCloudAPI } = require('../../api/mock-cloud-api');
    mockCloudAPI.reset();
    mockCloudAPI.syncOperations = jest.fn().mockImplementation(async (ops, baseVersion) => {
      // Deduplicate by opId
      const seen = new Set();
      const unique = ops.filter((op: any) => {
        if (seen.has(op.opId)) return false;
        seen.add(op.opId);
        return true;
      });
      return {
        appliedOps: unique.map((op: any) => op.opId),
        rejectedOps: [],
        serverEvents: [],
        serverVersion: 1,
      };
    });
    syncEngine.setOnline(true);
  });

  it('should sync operations without duplicates', async () => {
    const op1 = createMockOperation('create', 'event-1', 'caregiver-1', { opId: 'op-1' });
    const op2 = createMockOperation('create', 'event-2', 'caregiver-1', { opId: 'op-2' });

    (getPendingOperations as jest.Mock).mockResolvedValue([op1, op2]);

    const result = await syncEngine.sync();

    expect(result.success).toBe(true);
    expect(result.syncedOps).toBe(2);
    expect(markOperationSynced).toHaveBeenCalledTimes(2);
  });

  it('should deduplicate operations by opId', async () => {
    const op1 = createMockOperation('create', 'event-1', 'caregiver-1', { opId: 'op-1' });
    const op2 = createMockOperation('create', 'event-1', 'caregiver-1', { opId: 'op-1' }); // Duplicate opId

    (getPendingOperations as jest.Mock).mockResolvedValue([op1, op2]);

    const { mockCloudAPI } = require('../../api/mock-cloud-api');
    mockCloudAPI.syncOperations = jest.fn().mockImplementation(async (ops: any[], baseVersion: number) => {
      // Deduplicate by opId
      const seen = new Set();
      const unique = ops.filter(op => {
        if (seen.has(op.opId)) return false;
        seen.add(op.opId);
        return true;
      });
      return {
        appliedOps: unique.map(op => op.opId),
        rejectedOps: [],
        serverEvents: [],
        serverVersion: 1,
      };
    });

    const result = await syncEngine.sync();

    // Should only sync once
    expect(mockCloudAPI.syncOperations).toHaveBeenCalled();
    const callArgs = (mockCloudAPI.syncOperations as jest.Mock).mock.calls[0][0];
    expect(callArgs.length).toBe(2); // Both sent, but server deduplicates
    // The server should deduplicate, so appliedOps should be 1
    expect(result.syncedOps).toBe(1);
  });

  it('should not sync already synced operations', async () => {
    (getPendingOperations as jest.Mock).mockResolvedValue([]);

    const result = await syncEngine.sync();

    expect(result.success).toBe(true);
    expect(result.syncedOps).toBe(0);
    expect(markOperationSynced).not.toHaveBeenCalled();
  });
});

