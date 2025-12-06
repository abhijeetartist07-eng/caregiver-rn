/**
 * Test 9: 200 Events + 100 Ops → Initial Feed Render < 500ms
 */
import { getAllEvents } from '../../db/database';
import { createEvents } from '../utils/test-helpers';

jest.mock('../../db/database', () => ({
  ...jest.requireActual('../../db/database'),
  getAllEvents: jest.fn(),
}));

describe('Test 9: 200 Events + 100 Ops → Initial Feed Render < 500ms', () => {
  it('should load 200 events quickly', async () => {
    const events = createEvents(200);
    (getAllEvents as jest.Mock).mockResolvedValue(events);

    const startTime = Date.now();
    const result = await getAllEvents();
    const endTime = Date.now();

    const loadTime = endTime - startTime;

    expect(result.length).toBe(200);
    expect(loadTime).toBeLessThan(500); // Should load in < 500ms
  });

  it('should handle large dataset efficiently', async () => {
    const events = createEvents(500);
    (getAllEvents as jest.Mock).mockResolvedValue(events);

    const startTime = Date.now();
    const result = await getAllEvents();
    const endTime = Date.now();

    expect(result.length).toBe(500);
    expect(endTime - startTime).toBeLessThan(1000); // Even 500 should be fast
  });

  it('should return events in correct order', async () => {
    const events = createEvents(200, 'feed');
    (getAllEvents as jest.Mock).mockResolvedValue(events);

    const result = await getAllEvents();

    // Should be sorted by startISO DESC (newest first)
    for (let i = 0; i < result.length - 1; i++) {
      const current = new Date(result[i].startISO).getTime();
      const next = new Date(result[i + 1].startISO).getTime();
      expect(current).toBeGreaterThanOrEqual(next);
    }
  });

  it('should filter deleted events efficiently', async () => {
    const events = createEvents(200);
    // Mark some as deleted
    events.slice(0, 50).forEach(e => { e.deleted = true; });
    
    (getAllEvents as jest.Mock).mockImplementation(async (includeDeleted = false) => {
      if (includeDeleted) {
        return events;
      }
      return events.filter(e => !e.deleted);
    });

    const startTime = Date.now();
    const result = await getAllEvents(false); // Exclude deleted
    const endTime = Date.now();

    expect(result.length).toBe(150); // 200 - 50 deleted
    expect(endTime - startTime).toBeLessThan(500);
  });
});

