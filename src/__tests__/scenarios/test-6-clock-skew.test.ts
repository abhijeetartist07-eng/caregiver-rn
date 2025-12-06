/**
 * Test 6: Clock Skew ±5m Still Deterministic
 */
import { resolveConflict } from '../../utils/conflict-resolution';
import { createMockEvent } from '../utils/test-helpers';
import dayjs from 'dayjs';

describe('Test 6: Clock Skew ±5m Still Deterministic', () => {
  it('should use lexicographic comparison within ±5min skew', () => {
    const baseTime = dayjs();
    
    const local = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Local',
      updatedAtISO: baseTime.subtract(2, 'minute').toISOString(),
      lastModifiedBy: 'caregiver-z', // Later alphabetically
    });

    const remote = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Remote',
      updatedAtISO: baseTime.subtract(1, 'minute').toISOString(), // Within 5min
      lastModifiedBy: 'caregiver-a', // Earlier alphabetically
    });

    const { winner } = resolveConflict(local, remote);

    // Should use lexicographic (a < z)
    expect(winner.lastModifiedBy).toBe('caregiver-a');
    expect(winner.notes).toBe('Remote');
  });

  it('should use timestamp comparison outside ±5min skew', () => {
    const baseTime = dayjs();
    
    const local = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Local',
      updatedAtISO: baseTime.subtract(10, 'minute').toISOString(), // Outside 5min
      lastModifiedBy: 'caregiver-z',
    });

    const remote = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Remote',
      updatedAtISO: baseTime.subtract(1, 'minute').toISOString(), // Newer
      lastModifiedBy: 'caregiver-a',
    });

    const { winner } = resolveConflict(local, remote);

    // Should use timestamp (newer wins)
    expect(winner.lastModifiedBy).toBe('caregiver-a');
    expect(winner.notes).toBe('Remote');
  });

  it('should be deterministic with same inputs', () => {
    const baseTime = dayjs();
    
    const local = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      updatedAtISO: baseTime.subtract(2, 'minute').toISOString(),
      lastModifiedBy: 'caregiver-z',
    });

    const remote = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      updatedAtISO: baseTime.subtract(1, 'minute').toISOString(),
      lastModifiedBy: 'caregiver-a',
    });

    // Run multiple times
    const result1 = resolveConflict(local, remote);
    const result2 = resolveConflict(local, remote);
    const result3 = resolveConflict(local, remote);

    // Should always produce same result
    expect(result1.winner.lastModifiedBy).toBe(result2.winner.lastModifiedBy);
    expect(result2.winner.lastModifiedBy).toBe(result3.winner.lastModifiedBy);
  });

  it('should handle exactly 5 minute difference', () => {
    const baseTime = dayjs();
    
    const local = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      updatedAtISO: baseTime.subtract(5, 'minute').toISOString(),
      lastModifiedBy: 'caregiver-z',
    });

    const remote = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      updatedAtISO: baseTime.toISOString(),
      lastModifiedBy: 'caregiver-a',
    });

    const { winner } = resolveConflict(local, remote);

    // 5 minutes is within skew, should use lexicographic
    expect(winner.lastModifiedBy).toBe('caregiver-a');
  });
});

