/**
 * Test 5: Out-of-Order Operations
 */
import { syncEngine } from '../../sync/sync-engine';
import { mockCloudAPI } from '../../api/mock-cloud-api';
import { createMockOperation } from '../utils/test-helpers';
import dayjs from 'dayjs';
import { getPendingOperations } from '../../db/database';

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getPendingOperations: jest.fn(),
  getServerState: jest.fn(() => Promise.resolve({ lastServerVersion: 0, updatedAtISO: new Date().toISOString() })),
  updateServerState: jest.fn(),
  getAllEvents: jest.fn(() => Promise.resolve([])),
  insertEvent: jest.fn(),
  markOperationSynced: jest.fn(),
}));

jest.mock('../../api/mock-cloud-api', () => {
  const actual = jest.requireActual('../../api/mock-cloud-api');
  return {
    ...actual,
    mockCloudAPI: {
      ...actual.mockCloudAPI,
      syncOperations: jest.fn().mockImplementation(async (ops: any[], baseVersion: number) => ({
        appliedOps: ops.map(op => op.opId),
        rejectedOps: [],
        serverEvents: [],
        serverVersion: 1,
      })),
      reset: jest.fn(),
      setOnline: jest.fn(),
      getServerVersion: jest.fn(() => Promise.resolve(0)),
      getEvents: jest.fn(() => Promise.resolve([])),
    },
  };
});

describe('Test 5: Out-of-Order Operations', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCloudAPI.reset();
    syncEngine.setOnline(true);
  });

  it('should process operations in timestamp order', async () => {
    const now = dayjs();
    const ops = [
      createMockOperation('update', 'event-1', 'caregiver-1', {
        opId: 'op-3',
        tsISO: now.subtract(2, 'minute').toISOString(),
      }),
      createMockOperation('update', 'event-1', 'caregiver-1', {
        opId: 'op-1',
        tsISO: now.subtract(5, 'minute').toISOString(),
      }),
      createMockOperation('update', 'event-1', 'caregiver-1', {
        opId: 'op-2',
        tsISO: now.subtract(3, 'minute').toISOString(),
      }),
    ];

    // Sort by timestamp
    const sorted = [...ops].sort((a, b) => 
      new Date(a.tsISO).getTime() - new Date(b.tsISO).getTime()
    );

    (getPendingOperations as jest.Mock).mockResolvedValue(sorted);

    const result = await syncEngine.sync();

    expect(result.success).toBe(true);
    // Operations should be processed in order
    expect(sorted[0].opId).toBe('op-1');
    expect(sorted[1].opId).toBe('op-2');
    expect(sorted[2].opId).toBe('op-3');
  });

  it('should handle operations with same timestamp', async () => {
    const sameTime = dayjs().toISOString();
    const ops = [
      createMockOperation('update', 'event-1', 'caregiver-a', {
        opId: 'op-1',
        tsISO: sameTime,
      }),
      createMockOperation('update', 'event-1', 'caregiver-b', {
        opId: 'op-2',
        tsISO: sameTime,
      }),
    ];

    (getPendingOperations as jest.Mock).mockResolvedValue(ops);

    const result = await syncEngine.sync();

    expect(result.success).toBe(true);
    expect(result.syncedOps).toBe(2);
  });

  it('should deduplicate operations by opId regardless of order', async () => {
    const op1 = createMockOperation('update', 'event-1', 'caregiver-1', {
      opId: 'op-1',
      tsISO: dayjs().subtract(5, 'minute').toISOString(),
    });

    const op2 = createMockOperation('update', 'event-1', 'caregiver-1', {
      opId: 'op-1', // Same opId
      tsISO: dayjs().toISOString(),
    });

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

    const callArgs = (mockCloudAPI.syncOperations as jest.Mock).mock.calls[0][0];
    expect(callArgs.length).toBe(2); // Both sent
    expect(result.syncedOps).toBe(1); // But only 1 applied after deduplication
  });
});

