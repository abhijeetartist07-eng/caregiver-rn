import 'react-native-get-random-values';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { useCaregiverStore } from '../src/state/caregiver-store';
import { useEventStore } from '../src/state/event-store';
import { getDatabase, checkDatabaseCorruption, safeResetDatabase } from '../src/db/database';
import { logger } from '../src/utils/logger';
import { SafeResetDialog } from '../src/components/SafeResetDialog';

export default function RootLayout() {
  const initializeCaregivers = useCaregiverStore(state => state.initializeCaregivers);
  const loadEvents = useEventStore(state => state.loadEvents);
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [corruptionChecked, setCorruptionChecked] = useState(false); // Prevent multiple checks

  useEffect(() => {
    // Only check once on mount
    if (corruptionChecked) return;
    
    logger.info('APP', 'Initializing app...');
    setCorruptionChecked(true);
    
    // Initialize database with corruption check
    getDatabase()
      .then(async () => {
        logger.info('APP', 'Database initialized');
        
        // Check for corruption after initialization
        const isCorrupted = await checkDatabaseCorruption();
        if (isCorrupted) {
          // Log only once
          logger.error('DB', 'Database corruption detected');
          setShowResetDialog(true);
        }
      })
      .catch(async (error) => {
        // Check if error indicates corruption
        // Error can be in different formats, so check multiple ways
        const errorMessage = (error?.message || '').toLowerCase();
        const errorString = JSON.stringify(error || {}).toLowerCase();
        const errorCause = (error?.cause?.message || '').toLowerCase();
        const fullErrorText = `${errorMessage} ${errorString} ${errorCause}`.toLowerCase();
        
        // Check for various corruption indicators
        const isCorruption = 
          fullErrorText.includes('corrupted') ||
          fullErrorText.includes('database is locked') ||
          fullErrorText.includes('syntax error') ||
          fullErrorText.includes('no such table') ||
          fullErrorText.includes('no such column') ||
          fullErrorText.includes('caregiverid') || // Specific to our schema corruption
          errorMessage.includes('migration failed') || // Migration failures often indicate corruption
          errorMessage.includes('database corruption detected'); // Explicit corruption message
        
        if (isCorruption) {
          // Log only once
          logger.error('DB', 'Database corruption detected - showing reset dialog');
          // Show dialog immediately
          setShowResetDialog(true);
        } else {
          // Even if not detected, if initialization failed, it might be corruption
          // Show dialog as a safety measure
          logger.warn('DB', 'Database initialization failed - showing reset dialog as precaution');
          setShowResetDialog(true);
        }
      });
    
    // Initialize caregivers
    initializeCaregivers().then(() => {
      logger.info('APP', 'Caregivers initialized');
    }).catch((error) => {
      logger.error('APP', 'Caregiver initialization failed', error);
    });
  }, []);

  const handleReset = async () => {
    await safeResetDatabase();
    setShowResetDialog(false);
    // Reload events after reset
    try {
      await loadEvents();
      logger.info('APP', 'Events reloaded after database reset');
    } catch (error) {
      logger.error('APP', 'Failed to reload events after reset', error);
    }
  };

  return (
    <>
      <Stack
        screenOptions={{
          headerStyle: {
            backgroundColor: '#2196F3',
          },
          headerTintColor: '#fff',
          headerTitleStyle: {
            fontWeight: 'bold',
          },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Baby Sync' }} />
        <Stack.Screen name="caregiver-switcher" options={{ title: 'Select Caregiver' }} />
        <Stack.Screen name="event-form" options={{ title: 'Event' }} />
        <Stack.Screen name="scenario-runner" options={{ title: 'Scenario Runner' }} />
      </Stack>
      
      <SafeResetDialog
        visible={showResetDialog}
        onReset={handleReset}
        onDismiss={() => setShowResetDialog(false)}
      />
    </>
  );
}

