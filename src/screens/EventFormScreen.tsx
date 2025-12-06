import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
} from 'react-native';
import { useEventStore } from '../state/event-store';
import { useCaregiverStore } from '../state/caregiver-store';
import type { EventType, CareEvent } from '../models/types';
import { useRouter, useLocalSearchParams } from 'expo-router';
import dayjs from 'dayjs';

export const EventFormScreen: React.FC = () => {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const { createEvent, updateEvent, getEventById } = useEventStore();
  const { currentCaregiver } = useCaregiverStore();

  const [type, setType] = useState<EventType>('feed');
  const [startISO, setStartISO] = useState(dayjs().toISOString());
  const [endISO, setEndISO] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [isEdit, setIsEdit] = useState(false);

  useEffect(() => {
    if (params.id) {
      loadEvent();
    }
  }, [params.id]);

  const loadEvent = async () => {
    if (!params.id) return;
    const event = await getEventById(params.id);
    if (event) {
      setIsEdit(true);
      setType(event.type);
      setStartISO(event.startISO);
      setEndISO(event.endISO || '');
      setNotes(event.notes || '');
    }
  };

  const handleSave = async () => {
    if (!currentCaregiver) {
      Alert.alert('Error', 'Please select a caregiver first');
      return;
    }

    setLoading(true);
    try {
      if (isEdit && params.id) {
        await updateEvent(params.id, {
          type,
          startISO,
          endISO: endISO || undefined,
          notes: notes || undefined,
        });
      } else {
        await createEvent(type, startISO, endISO || undefined, notes || undefined);
      }
      router.back();
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to save event');
    } finally {
      setLoading(false);
    }
  };

  const formatDateTimeLocal = (iso: string): string => {
    return dayjs(iso).format('YYYY-MM-DDTHH:mm');
  };

  const parseDateTimeLocal = (local: string): string => {
    return dayjs(local).toISOString();
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.form}>
        <Text style={styles.label}>Event Type</Text>
        <View style={styles.typeButtons}>
          {(['feed', 'diaper', 'sleep'] as EventType[]).map(t => (
            <TouchableOpacity
              key={t}
              style={[styles.typeButton, type === t && styles.typeButtonActive]}
              onPress={() => setType(t)}
            >
              <Text
                style={[
                  styles.typeButtonText,
                  type === t && styles.typeButtonTextActive,
                ]}
              >
                {t.toUpperCase()}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.label}>Start Time</Text>
        <TextInput
          style={styles.input}
          value={formatDateTimeLocal(startISO)}
          onChangeText={text => setStartISO(parseDateTimeLocal(text))}
          placeholder="YYYY-MM-DDTHH:mm"
        />

        <Text style={styles.label}>End Time (optional)</Text>
        <TextInput
          style={styles.input}
          value={endISO ? formatDateTimeLocal(endISO) : ''}
          onChangeText={text => setEndISO(text ? parseDateTimeLocal(text) : '')}
          placeholder="YYYY-MM-DDTHH:mm"
        />

        <Text style={styles.label}>Notes (optional)</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          value={notes}
          onChangeText={setNotes}
          placeholder="Add notes..."
          multiline
          numberOfLines={4}
        />

        <TouchableOpacity
          style={[styles.saveButton, loading && styles.saveButtonDisabled]}
          onPress={handleSave}
          disabled={loading}
        >
          <Text style={styles.saveButtonText}>
            {loading ? 'Saving...' : isEdit ? 'Update' : 'Create'}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF',
  },
  form: {
    padding: 20,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
    marginTop: 16,
  },
  typeButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  typeButton: {
    flex: 1,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
  },
  typeButtonActive: {
    backgroundColor: '#2196F3',
  },
  typeButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#666',
  },
  typeButtonTextActive: {
    color: '#FFF',
  },
  input: {
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#FFF',
  },
  textArea: {
    minHeight: 100,
    textAlignVertical: 'top',
  },
  saveButton: {
    backgroundColor: '#2196F3',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 24,
  },
  saveButtonDisabled: {
    opacity: 0.5,
  },
  saveButtonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '600',
  },
});

