import React from 'react';
import { View, Text, Switch, StyleSheet } from 'react-native';

interface OfflineToggleProps {
  isOffline: boolean;
  onToggle: (value: boolean) => void;
  pendingOps: number;
}

export const OfflineToggle: React.FC<OfflineToggleProps> = ({
  isOffline,
  onToggle,
  pendingOps,
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <Text style={styles.label}>Offline Mode</Text>
        <Switch value={isOffline} onValueChange={onToggle} />
      </View>
      {pendingOps > 0 && (
        <Text style={styles.queueText}>
          {pendingOps} operation{pendingOps !== 1 ? 's' : ''} queued
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 12,
    backgroundColor: '#F5F5F5',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
    color: '#333',
  },
  queueText: {
    fontSize: 12,
    color: '#FF9800',
    marginTop: 4,
    fontWeight: '500',
  },
});

