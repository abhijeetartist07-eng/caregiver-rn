/**
 * Unit tests for Sync Engine
 */
import { syncEngine } from '../sync/sync-engine';
import { mockCloudAPI } from '../api/mock-cloud-api';
import { getPendingOperations, markOperationSynced, getServerState } from '../db/database';
import { createMockOperation } from './utils/test-helpers';

jest.mock('../db/database', () => ({
  ...jest.requireActual('../db/database'),
  getPendingOperations: jest.fn(),
  markOperationSynced: jest.fn(),
  getServerState: jest.fn(),
  updateServerState: jest.fn(),
  getAllEvents: jest.fn(() => Promise.resolve([])),
  insertEvent: jest.fn(),
}));

jest.mock('../api/mock-cloud-api', () => {
  const actual = jest.requireActual('../api/mock-cloud-api');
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

describe('SyncEngine', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCloudAPI.reset();
    syncEngine.setOnline(true);
  });

  describe('sync()', () => {
    it('should return error when offline', async () => {
      syncEngine.setOnline(false);
      const result = await syncEngine.sync();

      expect(result.success).toBe(false);
      expect(result.error).toBe('Offline');
    });

    it('should sync pending operations', async () => {
      const op = createMockOperation('create', 'event-1', 'caregiver-1');
      const { mockCloudAPI } = require('../api/mock-cloud-api');
      (getPendingOperations as jest.Mock).mockResolvedValue([op]);
      (getServerState as jest.Mock).mockResolvedValue({ lastServerVersion: 0, updatedAtISO: new Date().toISOString() });
      mockCloudAPI.syncOperations = jest.fn().mockResolvedValue({
        appliedOps: [op.opId],
        rejectedOps: [],
        serverEvents: [],
        serverVersion: 1,
      });

      const result = await syncEngine.sync();

      expect(result.success).toBe(true);
      expect(mockCloudAPI.syncOperations).toHaveBeenCalled();
    });

    it('should handle sync errors with retry', async () => {
      const op = createMockOperation('create', 'event-1', 'caregiver-1');
      const { mockCloudAPI } = require('../api/mock-cloud-api');
      (getPendingOperations as jest.Mock).mockResolvedValue([op]);
      (getServerState as jest.Mock).mockResolvedValue({ lastServerVersion: 0, updatedAtISO: new Date().toISOString() });

      // First call fails, second succeeds
      mockCloudAPI.syncOperations = jest.fn()
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce({
          appliedOps: ['op-1'],
          rejectedOps: [],
          serverEvents: [],
          serverVersion: 1,
        });

      const result = await syncEngine.sync();

      // Should retry and eventually succeed
      expect(mockCloudAPI.syncOperations).toHaveBeenCalledTimes(2);
    });
  });

  describe('getPendingOpCount()', () => {
    it('should return correct count of pending operations', async () => {
      const ops = [
        createMockOperation('create', 'event-1', 'caregiver-1'),
        createMockOperation('update', 'event-2', 'caregiver-1'),
      ];
      (getPendingOperations as jest.Mock).mockResolvedValue(ops);

      const count = await syncEngine.getPendingOpCount();

      expect(count).toBe(2);
    });
  });
});

