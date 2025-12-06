import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Caregiver } from '../models/types';
import { v4 as uuidv4 } from 'uuid';
import { syncEngine } from '../sync/sync-engine';

interface CaregiverState {
  caregivers: Caregiver[];
  currentCaregiverId: string | null;
  currentCaregiver: Caregiver | null;
  deviceId: string | null;
  // Per-caregiver offline state
  caregiverOfflineState: Record<string, boolean>;
  initializeCaregivers: () => Promise<void>;
  setCurrentCaregiver: (id: string) => void;
  addCaregiver: (name: string) => void;
  setDeviceId: (id: string) => void;
  setCaregiverOffline: (caregiverId: string, isOffline: boolean) => void;
  getCaregiverOffline: (caregiverId: string) => boolean;
}

const getDeviceId = async (): Promise<string> => {
  // In a real app, use expo-device or similar
  // For now, generate a persistent device ID
  try {
    const stored = await AsyncStorage.getItem('device_id');
    if (stored) {
      return stored;
    }
  } catch (e) {
    // Ignore
  }
  const deviceId = `device_${uuidv4()}`;
  try {
    await AsyncStorage.setItem('device_id', deviceId);
  } catch (e) {
    // Ignore
  }
  return deviceId;
};

export const useCaregiverStore = create<CaregiverState>()(
  persist(
    (set, get) => ({
      caregivers: [],
      currentCaregiverId: null,
      currentCaregiver: null,
      deviceId: null,
      caregiverOfflineState: {} as Record<string, boolean>,

      setDeviceId: (id: string) => {
        set({ deviceId: id });
      },

      setCaregiverOffline: (caregiverId: string, isOffline: boolean) => {
        const state = get();
        set({
          caregiverOfflineState: {
            ...state.caregiverOfflineState,
            [caregiverId]: isOffline,
          },
        });
      },

      getCaregiverOffline: (caregiverId: string) => {
        const state = get();
        return state.caregiverOfflineState[caregiverId] || false;
      },

      initializeCaregivers: async () => {
        const state = get();
        if (state.caregivers.length === 0) {
          let deviceId = state.deviceId;
          if (!deviceId) {
            deviceId = await getDeviceId();
            set({ deviceId });
          }
          const caregiver1: Caregiver = {
            id: uuidv4(),
            name: 'Caregiver A',
            deviceId,
          };
          const caregiver2: Caregiver = {
            id: uuidv4(),
            name: 'Caregiver B',
            deviceId: `device_${uuidv4()}`,
          };
          set({
            caregivers: [caregiver1, caregiver2],
            currentCaregiverId: caregiver1.id,
            currentCaregiver: caregiver1,
          });
        } else if (state.currentCaregiverId) {
          const current = state.caregivers.find(c => c.id === state.currentCaregiverId);
          set({ currentCaregiver: current || null });
        }
      },

      setCurrentCaregiver: (id: string) => {
        const caregiver = get().caregivers.find(c => c.id === id);
        set({
          currentCaregiverId: id,
          currentCaregiver: caregiver || null,
        });
        // Update sync engine based on new caregiver's offline state
        const isOffline = get().getCaregiverOffline(id);
        console.log(`[CAREGIVER] Switched to ${caregiver?.name || id}, offline: ${isOffline}`);
        syncEngine.setOnline(!isOffline);
        // Also update mock API
        const { mockCloudAPI } = require('../api/mock-cloud-api');
        mockCloudAPI.setOnline(!isOffline);
      },

      addCaregiver: (name: string) => {
        const state = get();
        const deviceId = state.deviceId || `device_${uuidv4()}`;
        const newCaregiver: Caregiver = {
          id: uuidv4(),
          name,
          deviceId,
        };
        set({
          caregivers: [...state.caregivers, newCaregiver],
        });
      },
    }),
    {
      name: 'caregiver-storage',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);

