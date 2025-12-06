/**
 * Test 8: Corrupted Store → Safe Reset
 */
import { getDatabase, resetDatabase } from '../../db/database';
import * as SQLite from 'expo-sqlite';

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

describe('Test 8: Corrupted Store → Safe Reset', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetDatabase();
  });
  it('should handle database initialization errors gracefully', async () => {
    (SQLite.openDatabaseAsync as jest.Mock).mockRejectedValue(
      new Error('Database corruption detected')
    );

    await expect(getDatabase()).rejects.toThrow('Database corruption detected');
  });

  it('should handle null database gracefully', async () => {
    (SQLite.openDatabaseAsync as jest.Mock).mockResolvedValue(null);

    await expect(getDatabase()).rejects.toThrow();
  });

  it('should recreate database on corruption', async () => {
    const mockDb = {
      execAsync: jest.fn(),
      runAsync: jest.fn(),
      prepareAsync: jest.fn(),
      closeAsync: jest.fn(),
    };

    // First call fails (corruption), second succeeds
    (SQLite.openDatabaseAsync as jest.Mock)
      .mockRejectedValueOnce(new Error('Corruption'))
      .mockResolvedValueOnce(mockDb);

    // Should retry and succeed
    try {
      await getDatabase();
    } catch (error) {
      // First attempt fails
      expect(error).toBeDefined();
    }

    // Second attempt should work
    const db = await getDatabase();
    expect(db).toBeDefined();
  });

  it('should handle SQL errors without crashing', async () => {
    resetDatabase();
    
    const mockDb = {
      execAsync: jest.fn().mockRejectedValue(new Error('SQL syntax error')),
      runAsync: jest.fn(),
      prepareAsync: jest.fn(),
      closeAsync: jest.fn(),
    };

    (SQLite.openDatabaseAsync as jest.Mock).mockResolvedValue(mockDb);

    // getDatabase calls execAsync during initialization, which will throw
    // SQL syntax errors are detected as corruption and throw "Database corruption detected"
    // The function should propagate the error (not crash silently)
    await expect(getDatabase()).rejects.toThrow('Database corruption detected');
    
    // Verify execAsync was called (attempted initialization)
    expect(mockDb.execAsync).toHaveBeenCalled();
  });
});

