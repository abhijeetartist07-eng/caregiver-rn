import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useEventStore } from '../state/event-store';
import { useCaregiverStore } from '../state/caregiver-store';
import type { CareEvent, ConflictResolution } from '../models/types';
import { formatDateTime } from '../utils/time';
import { logger } from '../utils/logger';
import { mergeEvents } from '../utils/conflict-resolution';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export const EventDetailsScreen: React.FC = () => {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getEventById, deleteEvent } = useEventStore();
  const { caregivers } = useCaregiverStore();
  const [event, setEvent] = useState<CareEvent | null>(null);
  const [conflicts, setConflicts] = useState<ConflictResolution[]>([]);
  const [loading, setLoading] = useState(true);

  // Get caregiver name from ID
  const getCaregiverName = (caregiverId: string): string => {
    const caregiver = caregivers.find(c => c.id === caregiverId);
    return caregiver ? caregiver.name : caregiverId;
  };

  // Generate conflicts from operations history
  const generateConflictsFromOperations = async (
    eventOps: any[],
    loadedEvent: CareEvent,
    caregiversList: string[],
    conflictDetails: ConflictResolution[]
  ) => {
    const sortedOps = eventOps.sort((a, b) => new Date(a.tsISO).getTime() - new Date(b.tsISO).getTime());
    
    // Track field-level changes
    const fieldChanges = new Map<string, Array<{ caregiverId: string, value: any, timestamp: string }>>();
    
    sortedOps.forEach(op => {
      if (op.kind === 'update' && op.patch) {
        Object.keys(op.patch).forEach(field => {
          if (!fieldChanges.has(field)) {
            fieldChanges.set(field, []);
          }
          const fieldData = fieldChanges.get(field)!;
          const fieldValue = (op.patch as Record<string, any>)[field];
          
          const lastChange = fieldData[fieldData.length - 1];
          if (!lastChange || lastChange.caregiverId !== op.actorId || lastChange.value !== fieldValue) {
            fieldData.push({
              caregiverId: op.actorId,
              value: fieldValue,
              timestamp: op.tsISO,
            });
          }
        });
      }
    });
    
    // Create conflicts for fields modified by multiple caregivers
    fieldChanges.forEach((changes, field) => {
      const uniqueCaregivers = new Set(changes.map(c => c.caregiverId));
      
      if (uniqueCaregivers.size > 1) {
        const firstChange = changes[0];
        const lastChange = changes[changes.length - 1];
        const currentValue = (loadedEvent as Record<string, any>)[field];
        const winner = currentValue === lastChange.value ? 'remote' : 'local';
        
        const fieldDisplayName = field === 'startISO' ? 'Start Time' :
                               field === 'endISO' ? 'End Time' :
                               field === 'notes' ? 'Notes' :
                               field === 'type' ? 'Type' :
                               field;
        
        conflictDetails.push({
          field: fieldDisplayName,
          winner: winner,
          reason: `Field "${fieldDisplayName}" was modified by ${uniqueCaregivers.size} caregivers (${Array.from(uniqueCaregivers).map(id => getCaregiverName(id)).join(', ')}). Conflict resolved using LWW policy.`,
          localValue: `${getCaregiverName(firstChange.caregiverId)}: "${firstChange.value}" at ${formatDateTime(firstChange.timestamp)}`,
          remoteValue: `${getCaregiverName(lastChange.caregiverId)}: "${lastChange.value}" at ${formatDateTime(lastChange.timestamp)}`,
        });
      }
    });
    
    // Add version conflict if multiple caregivers modified
    const caregiversSet = new Set(caregiversList);
    if (caregiversSet.size > 1 && loadedEvent.version > 1) {
      const versionOps = sortedOps.filter(op => op.kind === 'update');
      if (versionOps.length > 1) {
        const firstOp = versionOps[0];
        const lastOp = versionOps[versionOps.length - 1];
        
        conflictDetails.push({
          field: 'Version & Timestamp',
          winner: loadedEvent.lastModifiedBy === lastOp.actorId ? 'remote' : 'local',
          reason: `Event was updated ${loadedEvent.version} times by ${caregiversSet.size} caregivers. Conflict resolved using LWW policy - version ${loadedEvent.version} won.`,
          localValue: `Version ${firstOp.baseVersion || 1} by ${getCaregiverName(firstOp.actorId)} at ${formatDateTime(firstOp.tsISO)}`,
          remoteValue: `Version ${loadedEvent.version} by ${getCaregiverName(loadedEvent.lastModifiedBy)} at ${formatDateTime(loadedEvent.updatedAtISO)}`,
        });
      }
    }
    
    // If no field conflicts but multiple caregivers, add generic conflict
    if (conflictDetails.length === 0 && caregiversSet.size > 1) {
      const firstOp = sortedOps[0];
      const lastOp = sortedOps[sortedOps.length - 1];
      
      conflictDetails.push({
        field: 'Version & Timestamp',
        winner: loadedEvent.lastModifiedBy === lastOp.actorId ? 'remote' : 'local',
        reason: `Event was modified by multiple caregivers (${caregiversList.map(id => getCaregiverName(id)).join(', ')}). Conflict resolved using LWW policy.`,
        localValue: `Version ${firstOp.baseVersion || 1} by ${getCaregiverName(firstOp.actorId)} at ${formatDateTime(firstOp.tsISO)}`,
        remoteValue: `Version ${loadedEvent.version} by ${getCaregiverName(loadedEvent.lastModifiedBy)} at ${formatDateTime(loadedEvent.updatedAtISO)}`,
      });
    }
  };

  // Load event and conflict details
  useEffect(() => {
    const loadEventDetails = async () => {
      if (!id) {
        router.back();
        return;
      }

      setLoading(true);
      
      try {
        // Load event from store
        const loadedEvent = await getEventById(id);
        if (!loadedEvent) {
          logger.error('EVENT_DETAILS', `Event ${id} not found`);
          router.back();
          return;
        }

        setEvent(loadedEvent);

        // Always check for conflicts from operations history
        try {
          const { getAllOperations } = await import('../db/database');
          const { mockCloudAPI } = await import('../api/mock-cloud-api');
          const { mergeEvents, resolveConflict } = await import('../utils/conflict-resolution');
          
          // Get operations history
          const allOps = await getAllOperations();
          const eventOps = allOps.filter(op => op.entityId === id && (op.kind === 'update' || op.kind === 'delete'));
          const caregiversSet = new Set(eventOps.map(op => op.actorId));
          const caregiversList = Array.from(caregiversSet);
          
          // Check if multiple caregivers modified this event
          const hasConflicts = caregiversSet.size > 1;
          
          if (hasConflicts) {
            const conflictDetails: ConflictResolution[] = [];
            
            // Try to get server event for comparison
            let serverEvent: CareEvent | null = null;
            try {
              serverEvent = await mockCloudAPI.getEvent(id);
            } catch (error) {
              logger.warn('EVENT_DETAILS', 'Could not fetch server event, using operations history only', error);
            }
            
            // If we have server event, use mergeEvents for detailed conflict info
            if (serverEvent && serverEvent.id === id) {
              const { conflicts: mergeConflictDetails, wasMerged } = mergeEvents(loadedEvent, serverEvent);
              
              if (wasMerged && mergeConflictDetails.length > 0) {
                // Enhance conflict details with caregiver names
                const enhancedConflicts = mergeConflictDetails.map(conflict => {
                  let localVal = conflict.localValue;
                  let remoteVal = conflict.remoteValue;
                  
                  // Format timestamps with caregiver names
                  if (conflict.field === 'updatedAtISO' || conflict.field === 'startISO' || conflict.field === 'endISO') {
                    localVal = `${getCaregiverName(loadedEvent.lastModifiedBy)}: "${formatDateTime(String(localVal))}"`;
                    remoteVal = `${getCaregiverName(serverEvent.lastModifiedBy)}: "${formatDateTime(String(remoteVal))}"`;
                  } else if (conflict.field === 'version') {
                    localVal = `Version ${localVal} by ${getCaregiverName(loadedEvent.lastModifiedBy)} at ${formatDateTime(loadedEvent.updatedAtISO)}`;
                    remoteVal = `Version ${remoteVal} by ${getCaregiverName(serverEvent.lastModifiedBy)} at ${formatDateTime(serverEvent.updatedAtISO)}`;
                  } else if (typeof localVal === 'string' && caregiversList.some(cgId => localVal.includes(cgId))) {
                    caregiversList.forEach(cgId => {
                      localVal = String(localVal).replace(cgId, getCaregiverName(cgId));
                    });
                  }
                  if (typeof remoteVal === 'string' && caregiversList.some(cgId => remoteVal.includes(cgId))) {
                    caregiversList.forEach(cgId => {
                      remoteVal = String(remoteVal).replace(cgId, getCaregiverName(cgId));
                    });
                  }
                  
                  return {
                    ...conflict,
                    field: conflict.field === 'updatedAtISO' ? 'Version & Timestamp' : conflict.field,
                    localValue: localVal,
                    remoteValue: remoteVal,
                  };
                });
                
                setConflicts(enhancedConflicts);
              } else {
                // Fallback: generate from operations history
                await generateConflictsFromOperations(eventOps, loadedEvent, caregiversList, conflictDetails);
                setConflicts(conflictDetails);
              }
            } else {
              // No server event, generate from operations history
              await generateConflictsFromOperations(eventOps, loadedEvent, caregiversList, conflictDetails);
              setConflicts(conflictDetails);
            }
          } else {
            setConflicts([]);
          }
        } catch (error) {
          logger.error('EVENT_DETAILS', 'Failed to fetch conflict details', error);
          setConflicts([]);
        }
      } catch (error) {
        logger.error('EVENT_DETAILS', 'Failed to load event', error);
        router.back();
      } finally {
        setLoading(false);
      }
    };

    loadEventDetails();
  }, [id]);

  const handleEdit = () => {
    if (event) {
      router.push(`/event-form?id=${event.id}`);
    }
  };

  const handleDelete = async () => {
    if (event) {
      await deleteEvent(event.id);
      router.back();
    }
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Text style={styles.backButtonText}>← Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Event Details</Text>
          <View style={styles.headerRight} />
        </View>
        <View style={styles.loaderContainer}>
          <ActivityIndicator size="large" color="#2196F3" />
          <Text style={styles.loaderText}>Loading event details...</Text>
        </View>
      </View>
    );
  }

  if (!event) {
    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Text style={styles.backButtonText}>← Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Event Details</Text>
          <View style={styles.headerRight} />
        </View>
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>Event not found</Text>
        </View>
      </View>
    );
  }

  const lastModifiedByName = getCaregiverName(event.lastModifiedBy);
  const hasConflicts = conflicts.length > 0;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backButtonText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Event Details</Text>
        <View style={styles.headerRight} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={true}
        bounces={true}
      >
        {/* Event Type Badge */}
        <View style={styles.typeBadgeContainer}>
          <View style={[styles.typeBadge, { backgroundColor: getTypeColor(event.type) }]}>
            <Text style={styles.typeBadgeText}>{getTypeIcon(event.type)} {event.type.toUpperCase()}</Text>
          </View>
          {hasConflicts && (
            <View style={styles.mergeBadge}>
              <Text style={styles.mergeBadgeText}>Merged ({conflicts.length})</Text>
            </View>
          )}
        </View>

        {/* Event Details */}
        <View style={styles.detailsSection}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Start Time</Text>
            <Text style={styles.detailValue}>{formatDateTime(event.startISO)}</Text>
          </View>

          {event.endISO && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>End Time</Text>
              <Text style={styles.detailValue}>{formatDateTime(event.endISO)}</Text>
            </View>
          )}

          {event.notes && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Notes</Text>
              <Text style={styles.detailValue}>{event.notes}</Text>
            </View>
          )}

          <View style={styles.divider} />

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Last Modified By</Text>
            <Text style={styles.detailValue}>{lastModifiedByName}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Updated At</Text>
            <Text style={styles.detailValue}>{formatDateTime(event.updatedAtISO)}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Version</Text>
            <Text style={styles.detailValue}>{event.version}</Text>
          </View>
        </View>

        {/* Conflict Details */}
        {hasConflicts && (
          <View style={styles.conflictsSection}>
            <Text style={styles.conflictTitle}>Merge Conflicts</Text>
            <Text style={styles.conflictSubtitle}>
              {conflicts.length} conflict{conflicts.length !== 1 ? 's' : ''} resolved using Last Write Wins (LWW) policy
            </Text>
            {conflicts.map((conflict, index) => (
              <View key={index} style={styles.conflictItem}>
                <Text style={styles.conflictField}>{conflict.field}</Text>
                <Text style={styles.conflictReason}>{conflict.reason}</Text>
                <View style={styles.conflictWinnerContainer}>
                  <Text style={styles.conflictWinner}>
                    Winner: {conflict.winner === 'local' ? 'Local' : 'Remote'}
                  </Text>
                </View>
                {conflict.localValue !== undefined && (
                  <View style={styles.conflictValueContainer}>
                    <Text style={styles.conflictValueLabel}>Local Value:</Text>
                    <Text style={styles.conflictValue}>{String(conflict.localValue)}</Text>
                  </View>
                )}
                {conflict.remoteValue !== undefined && (
                  <View style={styles.conflictValueContainer}>
                    <Text style={styles.conflictValueLabel}>Remote Value:</Text>
                    <Text style={styles.conflictValue}>{String(conflict.remoteValue)}</Text>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Action Buttons */}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.editButton} onPress={handleEdit}>
          <Text style={styles.editButtonText}>Edit</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.deleteButton} onPress={handleDelete}>
          <Text style={styles.deleteButtonText}>Delete</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

// Helper functions
const getTypeColor = (type: string): string => {
  const colors: Record<string, string> = {
    feed: '#4CAF50',
    sleep: '#FFC107',
    diaper: '#FF9800',
    play: '#2196F3',
  };
  return colors[type.toLowerCase()] || '#9E9E9E';
};

const getTypeIcon = (type: string): string => {
  const icons: Record<string, string> = {
    feed: '🍼',
    sleep: '😴',
    diaper: '👶',
    play: '🎮',
  };
  return icons[type.toLowerCase()] || '📝';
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
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: '#FFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 4,
  },
  backButton: {
    padding: 8,
    minWidth: 80,
  },
  backButtonText: {
    fontSize: 16,
    color: '#2196F3',
    fontWeight: '600',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    flex: 1,
    textAlign: 'center',
  },
  headerRight: {
    minWidth: 80,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 100, // Space for action buttons
  },
  loaderContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  loaderText: {
    marginTop: 16,
    fontSize: 16,
    color: '#666',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  errorText: {
    fontSize: 18,
    color: '#F44336',
  },
  typeBadgeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
    flexWrap: 'wrap',
    gap: 8,
  },
  typeBadge: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  typeBadgeText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '700',
  },
  mergeBadge: {
    backgroundColor: '#FFA500',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  mergeBadgeText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '600',
  },
  detailsSection: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  detailRow: {
    marginBottom: 16,
  },
  detailLabel: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  detailValue: {
    fontSize: 16,
    color: '#333',
    lineHeight: 24,
  },
  divider: {
    height: 1,
    backgroundColor: '#E0E0E0',
    marginVertical: 16,
  },
  conflictsSection: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  conflictTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FF9800',
    marginBottom: 8,
  },
  conflictSubtitle: {
    fontSize: 12,
    color: '#666',
    marginBottom: 16,
    fontStyle: 'italic',
  },
  conflictItem: {
    backgroundColor: '#FFF3E0',
    padding: 16,
    borderRadius: 8,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  conflictField: {
    fontSize: 16,
    fontWeight: '700',
    color: '#E65100',
    marginBottom: 8,
  },
  conflictReason: {
    fontSize: 13,
    color: '#666',
    marginBottom: 8,
    lineHeight: 18,
  },
  conflictWinnerContainer: {
    backgroundColor: '#E8F5E9',
    padding: 8,
    borderRadius: 4,
    marginBottom: 8,
  },
  conflictWinner: {
    fontSize: 13,
    fontWeight: '700',
    color: '#4CAF50',
  },
  conflictValueContainer: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#FFE0B2',
  },
  conflictValueLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#666',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  conflictValue: {
    fontSize: 12,
    color: '#333',
    marginTop: 2,
    flexWrap: 'wrap',
  },
  actions: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
    backgroundColor: '#FFF',
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 5,
    gap: 12,
  },
  editButton: {
    flex: 1,
    backgroundColor: '#2196F3',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  editButtonText: {
    color: '#FFF',
    fontWeight: '600',
    fontSize: 16,
  },
  deleteButton: {
    flex: 1,
    backgroundColor: '#F44336',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  deleteButtonText: {
    color: '#FFF',
    fontWeight: '600',
    fontSize: 16,
  },
});

