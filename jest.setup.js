import 'react-native-get-random-values';

// Mock expo-sqlite
jest.mock('expo-sqlite', () => {
  const mockStatement = {
    executeAsync: jest.fn().mockResolvedValue({
      getAllAsync: jest.fn().mockResolvedValue([]),
      getFirstAsync: jest.fn().mockResolvedValue(null),
    }),
    finalizeAsync: jest.fn().mockResolvedValue(undefined),
  };

  const mockDb = {
    execAsync: jest.fn().mockResolvedValue(undefined),
    runAsync: jest.fn().mockResolvedValue({ lastInsertRowId: 1, changes: 1 }),
    prepareAsync: jest.fn().mockResolvedValue(mockStatement),
    closeAsync: jest.fn().mockResolvedValue(undefined),
  };

  return {
    openDatabaseAsync: jest.fn(() => Promise.resolve(mockDb)),
  };
});

// Mock AsyncStorage
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  clear: jest.fn(),
}));

// Mock logger to avoid console spam in tests
jest.mock('./src/utils/logger', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    sync: jest.fn(),
    db: jest.fn(),
    event: jest.fn(),
    conflict: jest.fn(),
    operation: jest.fn(),
    getLogs: jest.fn(() => []),
    getLogsFormatted: jest.fn(() => ''),
    clear: jest.fn(),
    exportLogs: jest.fn(() => '[]'),
  },
}));

// Silence console warnings in tests
global.console = {
  ...console,
  warn: jest.fn(),
  error: jest.fn(),
};

