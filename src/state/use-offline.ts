import { useState, useEffect } from 'react';
import { syncEngine } from '../sync/sync-engine';
import { useCaregiverStore } from './caregiver-store';

export function useOffline() {
  const currentCaregiver = useCaregiverStore(state => state.currentCaregiver);
  const setCaregiverOffline = useCaregiverStore(state => state.setCaregiverOffline);
  // Subscribe to offline state for current caregiver specifically - this ensures reactivity
  const isOffline = useCaregiverStore(state => 
    state.currentCaregiver 
      ? (state.caregiverOfflineState[state.currentCaregiver.id] || false)
      : false
  );
  const [pendingOps, setPendingOps] = useState(0);

  const setIsOffline = (value: boolean) => {
    if (currentCaregiver) {
      setCaregiverOffline(currentCaregiver.id, value);
      syncEngine.setOnline(!value);
      // Also update mock API
      const { mockCloudAPI } = require('../api/mock-cloud-api');
      mockCloudAPI.setOnline(!value);
    }
  };

  // Update sync engine when caregiver or offline state changes
  useEffect(() => {
    if (currentCaregiver) {
      console.log(`[OFFLINE] Caregiver ${currentCaregiver.name} offline state: ${isOffline}`);
      syncEngine.setOnline(!isOffline);
      const { mockCloudAPI } = require('../api/mock-cloud-api');
      mockCloudAPI.setOnline(!isOffline);
    }
  }, [currentCaregiver?.id, isOffline]);

  useEffect(() => {
    const updatePendingOps = async () => {
      const count = currentCaregiver 
        ? await syncEngine.getPendingOpCount(currentCaregiver.id)
        : await syncEngine.getPendingOpCount();
      setPendingOps(count);
    };

    // Update immediately
    updatePendingOps();
    
    // Update more frequently (every 500ms) to catch quick syncs
    // This ensures queue indicator updates quickly when operations are synced
    const interval = setInterval(updatePendingOps, 500);
    
    return () => clearInterval(interval);
  }, [currentCaregiver?.id]);

  return {
    isOffline,
    setIsOffline,
    pendingOps,
  };
}

