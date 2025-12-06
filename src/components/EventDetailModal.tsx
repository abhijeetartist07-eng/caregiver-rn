import React from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import type { CareEvent, ConflictResolution } from '../models/types';
import { formatDateTime } from '../utils/time';
import { useCaregiverStore } from '../state/caregiver-store';

interface EventDetailModalProps {
  visible: boolean;
  event: CareEvent | null;
  conflicts: ConflictResolution[];
  loading?: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export const EventDetailModal: React.FC<EventDetailModalProps> = ({
  visible,
  event,
  conflicts,
  loading = false,
  onClose,
  onEdit,
  onDelete,
}) => {
  const { caregivers } = useCaregiverStore();
  
  if (!event) return null;
  
  // Get caregiver name from ID
  const getCaregiverName = (caregiverId: string): string => {
    const caregiver = caregivers.find(c => c.id === caregiverId);
    return caregiver ? caregiver.name : caregiverId;
  };
  
  const lastModifiedByName = getCaregiverName(event.lastModifiedBy);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity 
          style={styles.overlayTouchable}
          activeOpacity={1}
          onPress={onClose}
        />
        <View style={styles.modal} onStartShouldSetResponder={() => true}>
          <View style={styles.dragHandle} />
          <View style={styles.header}>
            <Text style={styles.title}>Event Details</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButtonContainer}>
              <Text style={styles.closeButton}>✕</Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.loaderContainer}>
              <ActivityIndicator size="large" color="#2196F3" />
              <Text style={styles.loaderText}>Loading event details...</Text>
            </View>
          ) : (
            <ScrollView 
              style={styles.scrollView}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={true}
              bounces={true}
              scrollEventThrottle={16}
              nestedScrollEnabled={true}
              removeClippedSubviews={false}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.section}>
                <Text style={styles.label}>Type</Text>
                <Text style={styles.value}>{event.type.toUpperCase()}</Text>
              </View>

            <View style={styles.section}>
              <Text style={styles.label}>Start Time</Text>
              <Text style={styles.value}>{formatDateTime(event.startISO)}</Text>
            </View>

            {event.endISO && (
              <View style={styles.section}>
                <Text style={styles.label}>End Time</Text>
                <Text style={styles.value}>{formatDateTime(event.endISO)}</Text>
              </View>
            )}

            {event.notes && (
              <View style={styles.section}>
                <Text style={styles.label}>Notes</Text>
                <Text style={styles.value} numberOfLines={0}>{event.notes}</Text>
              </View>
            )}

            <View style={styles.divider} />

            <View style={styles.section}>
              <Text style={styles.label}>Last Modified By</Text>
              <Text style={styles.value}>{lastModifiedByName}</Text>
            </View>

            <View style={styles.section}>
              <Text style={styles.label}>Updated At</Text>
              <Text style={styles.value}>{formatDateTime(event.updatedAtISO)}</Text>
            </View>

            <View style={styles.section}>
              <Text style={styles.label}>Version</Text>
              <Text style={styles.value}>{event.version}</Text>
            </View>

            {conflicts.length > 0 && (
              <>
                <View style={styles.divider} />
                <View style={styles.section}>
                  <Text style={styles.conflictTitle}>Merge Conflicts</Text>
                  <Text style={styles.conflictSubtitle}>
                    {conflicts.length} conflict{conflicts.length !== 1 ? 's' : ''} resolved using Last Write Wins (LWW) policy
                  </Text>
                  {conflicts.map((conflict, index) => (
                    <View key={index} style={styles.conflictItem}>
                      <Text style={styles.conflictField}>
                        {conflict.field}
                      </Text>
                      <Text style={styles.conflictReason}>{conflict.reason}</Text>
                      <View style={styles.conflictWinnerContainer}>
                        <Text style={styles.conflictWinner}>
                          Winner: {conflict.winner === 'local' ? 'Local' : 'Remote'}
                        </Text>
                      </View>
                      {conflict.localValue !== undefined && (
                        <View style={styles.conflictValueContainer}>
                          <Text style={styles.conflictValueLabel}>Local Value:</Text>
                          <Text style={styles.conflictValue} numberOfLines={0}>
                            {String(conflict.localValue)}
                          </Text>
                        </View>
                      )}
                      {conflict.remoteValue !== undefined && (
                        <View style={styles.conflictValueContainer}>
                          <Text style={styles.conflictValueLabel}>Remote Value:</Text>
                          <Text style={styles.conflictValue} numberOfLines={0}>
                            {String(conflict.remoteValue)}
                          </Text>
                        </View>
                      )}
                    </View>
                  ))}
                </View>
              </>
            )}
            </ScrollView>
          )}

          <View style={styles.actions}>
            <TouchableOpacity style={styles.editButton} onPress={onEdit}>
              <Text style={styles.editButtonText}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.deleteButton} onPress={onDelete}>
              <Text style={styles.deleteButtonText}>Delete</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  overlayTouchable: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  modal: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    minHeight: '60%',
    flexDirection: 'column',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 10,
    overflow: 'hidden',
  },
  dragHandle: {
    width: 40,
    height: 4,
    backgroundColor: '#CCC',
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    flexShrink: 0,
  },
  scrollView: {
    flex: 1,
    flexShrink: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 20,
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
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
  },
  closeButtonContainer: {
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeButton: {
    fontSize: 24,
    color: '#666',
    fontWeight: '300',
  },
  section: {
    marginBottom: 16,
  },
  label: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  value: {
    fontSize: 16,
    color: '#333',
    flexWrap: 'wrap',
  },
  divider: {
    height: 1,
    backgroundColor: '#E0E0E0',
    marginVertical: 16,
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 24,
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
    backgroundColor: '#FFF',
    gap: 12,
    flexShrink: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 5,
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

