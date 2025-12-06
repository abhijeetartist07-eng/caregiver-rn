import React, { useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { useCaregiverStore } from '../state/caregiver-store';
import { useRouter } from 'expo-router';

export const CaregiverSwitcherScreen: React.FC = () => {
  const { caregivers, currentCaregiver, initializeCaregivers, setCurrentCaregiver } =
    useCaregiverStore();
  const router = useRouter();

  useEffect(() => {
    initializeCaregivers();
  }, []);

  const handleSelectCaregiver = (id: string) => {
    setCurrentCaregiver(id);
    router.back();
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Select Caregiver</Text>
      <ScrollView style={styles.list}>
        {caregivers.map(caregiver => (
          <TouchableOpacity
            key={caregiver.id}
            style={[
              styles.item,
              currentCaregiver?.id === caregiver.id && styles.selectedItem,
            ]}
            onPress={() => handleSelectCaregiver(caregiver.id)}
          >
            <Text
              style={[
                styles.itemText,
                currentCaregiver?.id === caregiver.id && styles.selectedText,
              ]}
            >
              {caregiver.name}
            </Text>
            {currentCaregiver?.id === caregiver.id && (
              <Text style={styles.checkmark}>✓</Text>
            )}
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    padding: 20,
    color: '#333',
  },
  list: {
    flex: 1,
  },
  item: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    backgroundColor: '#FFF',
  },
  selectedItem: {
    backgroundColor: '#E3F2FD',
  },
  itemText: {
    fontSize: 16,
    color: '#333',
  },
  selectedText: {
    fontWeight: '600',
    color: '#2196F3',
  },
  checkmark: {
    fontSize: 20,
    color: '#2196F3',
  },
});

