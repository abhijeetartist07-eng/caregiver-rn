import React from 'react';
import { ActivityFeedScreen } from '../src/screens/ActivityFeedScreen';
import { View, TouchableOpacity, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useCaregiverStore } from '../src/state/caregiver-store';
import { logger } from '../src/utils/logger';

export default function HomeScreen() {
  const router = useRouter();
  const { currentCaregiver } = useCaregiverStore();

  React.useEffect(() => {
    logger.info('APP', 'Baby Sync app started');
    logger.info('APP', `Current caregiver: ${currentCaregiver?.name || 'None'}`);
  }, [currentCaregiver]);

  return (
    <View style={styles.container}>
      <View style={styles.headerActions}>
        <TouchableOpacity
          style={styles.headerButton}
          onPress={() => router.push('/caregiver-switcher')}
        >
          <Text style={styles.headerButtonText}>
            {currentCaregiver?.name || 'Select Caregiver'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerButton}
          onPress={() => router.push('/scenario-runner')}
        >
          <Text style={styles.headerButtonText}>Scenario</Text>
        </TouchableOpacity>
      </View>
      <ActivityFeedScreen />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerActions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    padding: 12,
    backgroundColor: '#FFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  headerButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#2196F3',
    borderRadius: 8,
  },
  headerButtonText: {
    color: '#FFF',
    fontWeight: '600',
  },
});

