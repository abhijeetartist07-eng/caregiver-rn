/**
 * Test 4: Delete vs Update Race
 */
import { resolveConflict } from '../../utils/conflict-resolution';
import type { CareEvent } from '../../models/types';
import { createMockEvent } from '../utils/test-helpers';
import dayjs from 'dayjs';

describe('Test 4: Delete vs Update Race', () => {
  it('should make delete win over update (tombstone wins)', () => {
    const local: CareEvent = createMockEvent('feed', {
      id: 'event-1',
      version: 2,
      notes: 'Updated notes',
      deleted: false,
      updatedAtISO: dayjs().toISOString(),
    });

    const remote: CareEvent = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      notes: 'Original notes',
      deleted: true, // Delete operation
      updatedAtISO: dayjs().subtract(1, 'hour').toISOString(),
    });

    const { winner, conflicts } = resolveConflict(local, remote);

    // Delete should win even though local has higher version
    expect(winner.deleted).toBe(true);
    expect(conflicts[0].reason).toContain('Tombstone wins');
  });

  it('should make local delete win over remote update', () => {
    const local: CareEvent = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      deleted: true, // Local delete
      updatedAtISO: dayjs().subtract(1, 'hour').toISOString(),
    });

    const remote: CareEvent = createMockEvent('feed', {
      id: 'event-1',
      version: 2,
      notes: 'Remote update',
      deleted: false,
      updatedAtISO: dayjs().toISOString(),
    });

    const { winner } = resolveConflict(local, remote);

    // Local delete should win
    expect(winner.deleted).toBe(true);
  });

  it('should prioritize delete even with lower version', () => {
    const local: CareEvent = createMockEvent('feed', {
      id: 'event-1',
      version: 10,
      notes: 'Heavily updated',
      deleted: false,
      updatedAtISO: dayjs().toISOString(),
    });

    const remote: CareEvent = createMockEvent('feed', {
      id: 'event-1',
      version: 1,
      deleted: true, // Delete
      updatedAtISO: dayjs().subtract(1, 'day').toISOString(),
    });

    const { winner } = resolveConflict(local, remote);

    // Delete should always win
    expect(winner.deleted).toBe(true);
    expect(winner.version).toBe(1);
  });
});

