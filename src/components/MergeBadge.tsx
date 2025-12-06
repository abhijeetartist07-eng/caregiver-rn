import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

interface MergeBadgeProps {
  conflicts: number;
  isEdit?: boolean; // Indicates if this is a simple edit (not a conflict)
}

export const MergeBadge: React.FC<MergeBadgeProps> = ({ conflicts, isEdit = false }) => {
  // Show edit indicator for non-conflict edits
  if (conflicts === 0 && isEdit) {
    return (
      <View style={styles.editBadge}>
        <Text style={styles.badgeText}>Edited</Text>
      </View>
    );
  }

  // Show merge badge for conflicts
  if (conflicts > 0) {
    return (
      <View style={styles.badge}>
        <Text style={styles.badgeText}>Merged ({conflicts})</Text>
      </View>
    );
  }

  return null;
};

const styles = StyleSheet.create({
  badge: {
    backgroundColor: '#FFA500',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 8,
  },
  editBadge: {
    backgroundColor: '#9E9E9E',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 8,
  },
  badgeText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: '600',
  },
});

