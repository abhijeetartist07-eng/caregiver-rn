/**
 * Test 3: Conflict Resolution Scenario
 */
import { resolveConflict, mergeEvents } from '../../utils/conflict-resolution';
import type { CareEvent } from '../../models/types';
import { createMockEvent } from '../utils/test-helpers';
import dayjs from 'dayjs';

describe('Test 3: Conflict Resolution Scenario', () => {
  it('should resolve conflict using version (higher wins)', () => {
    const local = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Local change',
      updatedAtISO: dayjs().subtract(1, 'hour').toISOString(),
      lastModifiedBy: 'caregiver-a',
    });

    const remote = createMockEvent('feed', {
      id: 'event-1',
      version: 2,
      notes: 'Remote change',
      updatedAtISO: dayjs().toISOString(),
      lastModifiedBy: 'caregiver-b',
    });

    const { winner } = resolveConflict(local, remote);

    expect(winner.version).toBe(2);
    expect(winner.notes).toBe('Remote change');
  });

  it('should resolve conflict using timestamp when versions are equal', () => {
    const local = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Local change',
      updatedAtISO: dayjs().subtract(1, 'hour').toISOString(),
      lastModifiedBy: 'caregiver-a',
    });

    const remote = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Remote change',
      updatedAtISO: dayjs().toISOString(), // Newer
      lastModifiedBy: 'caregiver-b',
    });

    const { winner } = resolveConflict(local, remote);

    expect(winner.notes).toBe('Remote change');
    expect(winner.lastModifiedBy).toBe('caregiver-b');
  });

  it('should use lexicographic comparison within ±5min clock skew', () => {
    const now = dayjs();
    const local = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Local change',
      updatedAtISO: now.subtract(2, 'minute').toISOString(),
      lastModifiedBy: 'caregiver-z', // Alphabetically later
    });

    const remote = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Remote change',
      updatedAtISO: now.subtract(1, 'minute').toISOString(), // Within 5min
      lastModifiedBy: 'caregiver-a', // Alphabetically earlier
    });

    const { winner } = resolveConflict(local, remote);

    // Should use lexicographic comparison (a < z)
    expect(winner.notes).toBe('Remote change');
    expect(winner.lastModifiedBy).toBe('caregiver-a');
  });

  it('should merge events and detect conflicts', () => {
    const local = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Local notes',
      startISO: dayjs().subtract(1, 'hour').toISOString(),
    });

    const remote = createMockEvent('feed', {
      id: 'event-1',
      version: 2,
      notes: 'Remote notes',
      startISO: dayjs().toISOString(),
    });

    const { merged, conflicts, wasMerged } = mergeEvents(local, remote);

    expect(wasMerged).toBe(true);
    expect(conflicts.length).toBeGreaterThan(0);
    expect(merged.version).toBe(2);
    expect(merged.notes).toBe('Remote notes');
  });
});

