/**
 * Test 1: Offline Entry → Optimistic UI + Queued Ops
 */
import { useEventStore } from '../../state/event-store';
import { syncEngine } from '../../sync/sync-engine';
import { getPendingOperations } from '../../db/database';
import { createMockCaregiver } from '../utils/test-helpers';
import { useCaregiverStore } from '../../state/caregiver-store';

// Track operations for testing
const mockOperations: any[] = [];

// Mock the database
jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getPendingOperations: jest.fn(() => Promise.resolve(mockOperations.filter(op => !op.synced))),
  insertEvent: jest.fn(() => Promise.resolve()),
  insertOperation: jest.fn((op) => {
    mockOperations.push({ ...op, synced: false });
    return Promise.resolve();
  }),
}));

describe('Test 1: Offline Entry → Optimistic UI + Queued Ops', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOperations.length = 0;
    syncEngine.setOnline(false);
  });

  it('should create event optimistically when offline', async () => {
    const caregiver = createMockCaregiver('Caregiver A');
    useCaregiverStore.setState({
      currentCaregiver: caregiver,
      currentCaregiverId: caregiver.id,
    });

    const { createEvent } = useEventStore.getState();

    // Create event while offline
    const event = await createEvent('feed', new Date().toISOString(), undefined, 'Test offline entry');

    // Verify event was created immediately (optimistic UI)
    expect(event).toBeDefined();
    expect(event.type).toBe('feed');
    expect(event.notes).toBe('Test offline entry');
    expect(event.lastModifiedBy).toBe(caregiver.id);
  });

  it('should queue operation when offline', async () => {
    const caregiver = createMockCaregiver('Caregiver A');
    useCaregiverStore.setState({
      currentCaregiver: caregiver,
      currentCaregiverId: caregiver.id,
    });

    const { createEvent } = useEventStore.getState();
    await createEvent('feed', new Date().toISOString(), undefined, 'Test');

    // Check that operation is queued
    const pendingOps = await getPendingOperations();
    expect(pendingOps.length).toBeGreaterThan(0);
    expect(pendingOps[0].kind).toBe('create');
    expect(pendingOps[0].synced).toBe(false);
  });

  it('should show queue indicator with correct count', async () => {
    const caregiver = createMockCaregiver('Caregiver A');
    useCaregiverStore.setState({
      currentCaregiver: caregiver,
      currentCaregiverId: caregiver.id,
    });

    const { createEvent } = useEventStore.getState();
    
    // Create multiple events offline
    await createEvent('feed', new Date().toISOString());
    await createEvent('diaper', new Date().toISOString());
    await createEvent('sleep', new Date().toISOString());

    const pendingOps = await getPendingOperations();
    expect(pendingOps.length).toBe(3);
  });
});

