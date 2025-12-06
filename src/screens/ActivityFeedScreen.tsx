import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
} from 'react-native';
import { useEventStore } from '../state/event-store';
import { EventCard } from '../components/EventCard';
import { OfflineToggle } from '../components/OfflineToggle';
import { useOffline } from '../state/use-offline';
import type { CareEvent } from '../models/types';
import { useRouter } from 'expo-router';
import { logger } from '../utils/logger';
// Performance measurement for initial render
const measureFeedRenderTime = () => {
  const startTime = Date.now();
  return {
    end: (eventCount: number) => {
      const duration = Date.now() - startTime;
      logger.info('PERF', `Initial feed render: ${duration.toFixed(2)}ms (${eventCount} events)`);
      if (duration > 500) {
        logger.warn('PERF', `WARNING: Render time (${duration.toFixed(2)}ms) exceeds 500ms target!`);
      }
    }
  };
};

export const ActivityFeedScreen: React.FC = () => {
  const { events, loadEvents, sync } = useEventStore();
  const { isOffline, setIsOffline, pendingOps } = useOffline();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [renderTimer, setRenderTimer] = useState<ReturnType<typeof measureFeedRenderTime> | null>(null);
  const [eventConflictsMap, setEventConflictsMap] = useState<Map<string, boolean>>(new Map());

  const checkConflicts = async () => {
    try {
      const { getAllOperations } = await import('../db/database');
      const allOps = await getAllOperations();
      
      // Group operations by event ID
      const eventOpsMap = new Map<string, Set<string>>(); // eventId -> Set of caregiver IDs
      allOps.forEach(op => {
        if (op.kind === 'update' || op.kind === 'delete') {
          if (!eventOpsMap.has(op.entityId)) {
            eventOpsMap.set(op.entityId, new Set());
          }
          eventOpsMap.get(op.entityId)!.add(op.actorId);
        }
      });
      
      // Build conflicts map: event has conflict if modified by multiple caregivers
      const conflictsMap = new Map<string, boolean>();
      eventOpsMap.forEach((caregiverIds, eventId) => {
        conflictsMap.set(eventId, caregiverIds.size > 1);
      });
      
      setEventConflictsMap(conflictsMap);
    } catch (error) {
      logger.error('ACTIVITY_FEED', 'Failed to check conflicts', error);
    }
  };

  useEffect(() => {
    logger.info('ACTIVITY_FEED', 'Activity feed screen mounted');
    
    // Measure render time for performance testing (Test 9)
    const timer = measureFeedRenderTime();
    setRenderTimer(timer);
    
    loadEvents();
    
    // Check for conflicts by examining operations history
    checkConflicts();
    
    const interval = setInterval(() => {
      // Only sync if not offline
      if (!isOffline) {
        sync();
      }
      // Re-check conflicts periodically
      checkConflicts();
    }, 5000); // Sync every 5 seconds when online
    return () => clearInterval(interval);
  }, [isOffline]);

  // Measure render time when events are loaded
  useEffect(() => {
    if (events.length > 0 && renderTimer) {
      // Use setTimeout to measure after render completes
      setTimeout(() => {
        renderTimer.end(events.length);
        setRenderTimer(null);
      }, 0);
    }
  }, [events.length, renderTimer]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadEvents();
    if (!isOffline) {
      await sync();
    }
    await checkConflicts(); // Re-check conflicts after sync
    setRefreshing(false);
  };

  const handleEventPress = (event: CareEvent) => {
    router.push(`/event-details?id=${event.id}`);
  };


  const renderEvent = ({ item }: { item: CareEvent }) => {
    // Check if event has been edited (version > 1 indicates at least one edit)
    const isEdited = item.version > 1;
    
    // Check if this event had conflicts (modified by multiple caregivers)
    const hasConflicts = eventConflictsMap.get(item.id) || false;
    
    return (
      <EventCard
        event={item}
        onPress={() => handleEventPress(item)}
        conflicts={hasConflicts ? 1 : 0}
        isEdit={isEdited && !hasConflicts}
      />
    );
  };

  return (
    <View style={styles.container}>
      <OfflineToggle
        isOffline={isOffline}
        onToggle={setIsOffline}
        pendingOps={pendingOps}
      />
      <View style={styles.header}>
        <Text style={styles.title}>Activity Feed</Text>
        <TouchableOpacity
          style={styles.addButton}
          onPress={() => router.push('/event-form')}
        >
          <Text style={styles.addButtonText}>+</Text>
        </TouchableOpacity>
      </View>
      <FlatList
        data={events}
        renderItem={renderEvent}
        keyExtractor={item => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No events yet</Text>
            <Text style={styles.emptySubtext}>Tap + to create one</Text>
          </View>
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#FFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
  },
  addButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#2196F3',
    justifyContent: 'center',
    alignItems: 'center',
  },
  addButtonText: {
    fontSize: 24,
    color: '#FFF',
    fontWeight: 'bold',
  },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  emptyText: {
    fontSize: 18,
    color: '#666',
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#999',
  },
});

