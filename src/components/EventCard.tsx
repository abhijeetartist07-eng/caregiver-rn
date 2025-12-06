import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import type { CareEvent } from '../models/types';
import { formatDateTime } from '../utils/time';
import { MergeBadge } from './MergeBadge';
import { useCaregiverStore } from '../state/caregiver-store';

interface EventCardProps {
  event: CareEvent;
  onPress: () => void;
  conflicts?: number;
  isEdit?: boolean; // Indicates if this is a simple edit (not a conflict)
}

const getEventTypeColor = (type: string): string => {
  switch (type) {
    case 'feed':
      return '#4CAF50';
    case 'diaper':
      return '#FF9800';
    case 'sleep':
      return '#2196F3';
    default:
      return '#757575';
  }
};

const getEventTypeIcon = (type: string): string => {
  switch (type) {
    case 'feed':
      return '🍼';
    case 'diaper':
      return '💧';
    case 'sleep':
      return '😴';
    default:
      return '📝';
  }
};

export const EventCard: React.FC<EventCardProps> = ({ event, onPress, conflicts = 0, isEdit = false }) => {
  const { caregivers } = useCaregiverStore();
  const typeColor = getEventTypeColor(event.type);
  const icon = getEventTypeIcon(event.type);
  
  // Get caregiver name from ID
  const getCaregiverName = (caregiverId: string): string => {
    const caregiver = caregivers.find(c => c.id === caregiverId);
    return caregiver ? caregiver.name : caregiverId;
  };
  
  const lastModifiedByName = getCaregiverName(event.lastModifiedBy);

  return (
    <TouchableOpacity style={styles.card} onPress={onPress}>
      <View style={[styles.typeIndicator, { backgroundColor: typeColor }]} />
      <View style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.typeText}>
            {icon} {event.type.toUpperCase()}
          </Text>
          <MergeBadge conflicts={conflicts} isEdit={isEdit} />
        </View>
        <Text style={styles.time}>{formatDateTime(event.startISO)}</Text>
        {event.notes && (
          <Text style={styles.notes} numberOfLines={2}>
            {event.notes}
          </Text>
        )}
        <Text style={styles.meta}>
          by {lastModifiedByName} • v{event.version}
        </Text>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: '#FFF',
    borderRadius: 8,
    marginVertical: 4,
    marginHorizontal: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  typeIndicator: {
    width: 4,
    borderTopLeftRadius: 8,
    borderBottomLeftRadius: 8,
  },
  content: {
    flex: 1,
    padding: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  typeText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },
  time: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
  },
  notes: {
    fontSize: 12,
    color: '#888',
    marginBottom: 4,
  },
  meta: {
    fontSize: 10,
    color: '#AAA',
  },
});

