import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
} from 'react-native';
import { useEventStore } from '../state/event-store';
import { useCaregiverStore } from '../state/caregiver-store';
import { syncEngine } from '../sync/sync-engine';
import { mockCloudAPI } from '../api/mock-cloud-api';
import { nowISO } from '../utils/time';
import { v4 as uuidv4 } from 'uuid';

export const ScenarioRunnerScreen: React.FC = () => {
  const { createEvent, updateEvent, loadEvents } = useEventStore();
  const { caregivers, setCurrentCaregiver, setCaregiverOffline } = useCaregiverStore();
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);

  const addLog = (message: string) => {
    setLogs(prev => [...prev, `[${new Date().toLocaleTimeString()}] ${message}`]);
  };

  const runScenario = async () => {
    if (caregivers.length < 2) {
      Alert.alert('Error', 'Need at least 2 caregivers');
      return;
    }

    setRunning(true);
    setLogs([]);
    addLog('Starting conflict resolution scenario...');

    try {
      const caregiverA = caregivers[0];
      const caregiverB = caregivers[1];

      // Step 1: Create Event X
      addLog('Step 1: Creating Event X as Caregiver A');
      setCurrentCaregiver(caregiverA.id);
      const eventId = uuidv4();
      const event = await createEvent('feed', nowISO(), undefined, 'Initial notes');
      addLog(`Created event: ${event.id}`);

      // Step 2: Simulate Caregiver A offline → edit notes="A change"
      addLog('Step 2: Caregiver A goes offline and edits notes to "A change"');
      setCaregiverOffline(caregiverA.id, true);
      syncEngine.setOnline(false);
      mockCloudAPI.setOnline(false);
      await updateEvent(event.id, { notes: 'A change' });
      addLog('Caregiver A edited notes (offline)');

      // Step 3: Simulate Caregiver B online → edit same field notes="B change"
      // IMPORTANT: B edits based on OLD server version (before A's changes are synced)
      addLog('Step 3: Caregiver B (online) edits same field to "B change"');
      setCurrentCaregiver(caregiverB.id);
      // Ensure B is online (A stays offline)
      setCaregiverOffline(caregiverB.id, false);
      syncEngine.setOnline(true);
      mockCloudAPI.setOnline(true);
      
      // B edits using updateEvent - this will auto-sync, but A's operations are still queued
      // The key is that B's edit is based on the current server state (before A's changes)
      await updateEvent(event.id, { notes: 'B change' });
      addLog('Caregiver B edited notes (online) - B\'s change synced to server');

      // Step 4: Bring A online → run sync
      addLog('Step 4: Bringing Caregiver A online and syncing');
      setCurrentCaregiver(caregiverA.id);
      // Bring A online
      setCaregiverOffline(caregiverA.id, false);
      syncEngine.setOnline(true);
      const syncResult = await syncEngine.sync();
      addLog(`Sync completed: ${syncResult.syncedOps} ops synced, ${syncResult.conflicts} conflicts`);

      // Step 5: Show result
      await loadEvents();
      const finalEvent = await useEventStore.getState().getEventById(event.id);
      if (finalEvent) {
        addLog(`Final notes: "${finalEvent.notes}"`);
        addLog(`Final version: ${finalEvent.version}`);
        addLog(`Last modified by: ${finalEvent.lastModifiedBy}`);
        addLog('✓ Scenario completed! Check the activity feed to see the merge badge.');
      }

      Alert.alert(
        'Scenario Complete',
        `Conflict resolution applied. Final notes: "${finalEvent?.notes}". Check the activity feed for details.`
      );
    } catch (error: any) {
      addLog(`Error: ${error.message}`);
      Alert.alert('Error', error.message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.content}>
        <Text style={styles.title}>Scenario Runner</Text>
        <Text style={styles.description}>
          This scenario tests conflict resolution:
          {'\n\n'}
          1. Creates Event X
          {'\n'}
          2. Caregiver A (offline) edits notes="A change"
          {'\n'}
          3. Caregiver B (online) edits notes="B change"
          {'\n'}
          4. Bring A online → sync
          {'\n'}
          5. Show deterministic conflict resolution
        </Text>

        <TouchableOpacity
          style={[styles.button, running && styles.buttonDisabled]}
          onPress={runScenario}
          disabled={running}
        >
          <Text style={styles.buttonText}>
            {running ? 'Running...' : 'Run Scenario'}
          </Text>
        </TouchableOpacity>

        {logs.length > 0 && (
          <View style={styles.logsContainer}>
            <Text style={styles.logsTitle}>Logs:</Text>
            {logs.map((log, index) => (
              <Text key={index} style={styles.log}>
                {log}
              </Text>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF',
  },
  content: {
    padding: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 16,
    color: '#333',
  },
  description: {
    fontSize: 14,
    color: '#666',
    marginBottom: 24,
    lineHeight: 20,
  },
  button: {
    backgroundColor: '#4CAF50',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 24,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '600',
  },
  logsContainer: {
    backgroundColor: '#F5F5F5',
    padding: 12,
    borderRadius: 8,
    marginTop: 16,
  },
  logsTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
    color: '#333',
  },
  log: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
    fontFamily: 'monospace',
  },
});

