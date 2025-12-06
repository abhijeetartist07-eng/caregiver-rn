import React from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  Alert,
} from 'react-native';
import { logger } from '../utils/logger';

interface SafeResetDialogProps {
  visible: boolean;
  onReset: () => Promise<void>;
  onDismiss: () => void;
}

export const SafeResetDialog: React.FC<SafeResetDialogProps> = ({
  visible,
  onReset,
  onDismiss,
}) => {
  const handleReset = async () => {
    try {
      logger.info('DB', 'User initiated safe reset');
      await onReset();
      Alert.alert(
        'Reset Complete',
        'Database has been reset successfully. The app will continue normally.',
        [{ text: 'OK', onPress: onDismiss }]
      );
    } catch (error: any) {
      logger.error('DB', 'Safe reset failed', error);
      Alert.alert(
        'Reset Failed',
        `Failed to reset database: ${error.message}. Please restart the app.`,
        [{ text: 'OK' }]
      );
    }
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      onRequestClose={onDismiss}
    >
      <View style={styles.overlay}>
        <View style={styles.dialog}>
          <Text style={styles.title}>Database Corruption Detected</Text>
          <Text style={styles.message}>
            The local database appears to be corrupted. You can safely reset it to continue using the app.
          </Text>
          <Text style={styles.warning}>
            ⚠️ Note: Resetting will clear all local data. Synced data will be restored from the server.
          </Text>
          
          <View style={styles.buttonContainer}>
            <TouchableOpacity
              style={[styles.button, styles.resetButton]}
              onPress={handleReset}
            >
              <Text style={styles.resetButtonText}>Reset Database</Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={[styles.button, styles.dismissButton]}
              onPress={onDismiss}
            >
              <Text style={styles.dismissButtonText}>Continue Anyway</Text>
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
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  dialog: {
    backgroundColor: '#FFF',
    borderRadius: 12,
    padding: 24,
    width: '100%',
    maxWidth: 400,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#D32F2F',
    marginBottom: 12,
  },
  message: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
    marginBottom: 12,
  },
  warning: {
    fontSize: 12,
    color: '#FF9800',
    lineHeight: 18,
    marginBottom: 20,
    fontStyle: 'italic',
  },
  buttonContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  button: {
    flex: 1,
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  resetButton: {
    backgroundColor: '#D32F2F',
  },
  resetButtonText: {
    color: '#FFF',
    fontWeight: '600',
    fontSize: 14,
  },
  dismissButton: {
    backgroundColor: '#E0E0E0',
  },
  dismissButtonText: {
    color: '#666',
    fontWeight: '600',
    fontSize: 14,
  },
});

