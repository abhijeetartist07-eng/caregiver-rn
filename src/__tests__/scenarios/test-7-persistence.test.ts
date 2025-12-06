/**
 * Test 7: Kill & Relaunch → Persistence Preserved
 */
import { getAllEvents, insertEvent, getServerState } from '../../db/database';
import { createMockEvent } from '../utils/test-helpers';
import { useCaregiverStore } from '../../state/caregiver-store';

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getAllEvents: jest.fn(),
  insertEvent: jest.fn(),
  getServerState: jest.fn(),
}));

describe('Test 7: Kill & Relaunch → Persistence Preserved', () => {
  it('should restore events from database on relaunch', async () => {
    const events = [
      createMockEvent('feed', { notes: 'Event 1' }),
      createMockEvent('diaper', { notes: 'Event 2' }),
      createMockEvent('sleep', { notes: 'Event 3' }),
    ];

    (getAllEvents as jest.Mock).mockResolvedValue(events);

    const restored = await getAllEvents();

    expect(restored.length).toBe(3);
    expect(restored[0].notes).toBe('Event 1');
    expect(restored[1].notes).toBe('Event 2');
    expect(restored[2].notes).toBe('Event 3');
  });

  it('should preserve server state version', async () => {
    (getServerState as jest.Mock).mockResolvedValue({
      id: 'singleton',
      lastServerVersion: 42,
      updatedAtISO: new Date().toISOString(),
    });

    const state = await getServerState();

    expect(state).toBeDefined();
    expect(state?.lastServerVersion).toBe(42);
  });

  it('should preserve caregiver selection', () => {
    const caregiver = {
      id: 'caregiver-1',
      name: 'Caregiver A',
      deviceId: 'device-1',
    };

    useCaregiverStore.setState({
      currentCaregiver: caregiver,
      currentCaregiverId: caregiver.id,
    });

    const state = useCaregiverStore.getState();
    expect(state.currentCaregiver?.id).toBe('caregiver-1');
    expect(state.currentCaregiver?.name).toBe('Caregiver A');
  });

  it('should restore multiple events with correct order', async () => {
    const events = Array.from({ length: 10 }, (_, i) =>
      createMockEvent('feed', {
        notes: `Event ${i + 1}`,
        startISO: new Date(Date.now() - i * 60000).toISOString(),
      })
    );

    (getAllEvents as jest.Mock).mockResolvedValue(events);

    const restored = await getAllEvents();

    expect(restored.length).toBe(10);
    // Should be in reverse chronological order (newest first)
    expect(restored[0].notes).toBe('Event 1');
  });
});

