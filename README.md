# Baby Sync - Offline-First React Native App

A production-quality Expo (React Native + TypeScript) app demonstrating offline-first architecture with conflict resolution, deterministic sync, and optimistic UI.

## Demo

[▶️ Watch the demo](https://drive.google.com/file/d/1rBS7FbPQ6cqc2BwLGOGDT2qZWAwuHXqC/view?usp=sharing)


## 🎯 Features

### Core Features

1. **Caregiver Switching** - Switch between multiple caregivers (minimum 2 stored locally)
2. **Event Logging** - Create, edit, and soft delete events (feed, diaper, sleep)
3. **Offline Mode Simulation** - Toggle to force no network connection
4. **Operation Log** - Append-only operation log with deterministic sync
5. **Mock Cloud API** - In-memory mock server for testing sync behavior
6. **Conflict Resolution** - Last Write Wins (LWW) with tie-breakers
7. **Activity Feed** - Chronological feed with merge badges and provenance details
8. **Optimistic UI** - Immediate UI updates before sync completes
9. **Idempotent Operations** - Operations deduplicated by opId
10. **Server State Versioning** - Tracks last server version for sync coordination

## 🏗 Architecture

### Tech Stack

- **Framework**: Expo SDK 54 with React Native 0.76
- **Language**: TypeScript (strict mode)
- **Database**: SQLite (expo-sqlite) for local persistence
- **State Management**: Zustand with persistence
- **Time Handling**: dayjs with timezone support
- **Routing**: Expo Router (file-based routing)

### Project Structure

```
baby-sync/
├── app/                    # Expo Router screens
│   ├── _layout.tsx         # Root layout
│   ├── index.tsx           # Home/Activity Feed
│   ├── caregiver-switcher.tsx
│   ├── event-form.tsx
│   └── scenario-runner.tsx
├── src/
│   ├── api/                # Mock Cloud API
│   │   └── mock-cloud-api.ts
│   ├── components/         # Reusable UI components
│   │   ├── EventCard.tsx
│   │   ├── EventDetailModal.tsx
│   │   ├── MergeBadge.tsx
│   │   └── OfflineToggle.tsx
│   ├── db/                 # Database layer
│   │   ├── database.ts     # DB operations
│   │   └── schema.ts       # Schema definitions
│   ├── models/             # TypeScript types
│   │   └── types.ts
│   ├── screens/            # Screen components
│   │   ├── ActivityFeedScreen.tsx
│   │   ├── CaregiverSwitcherScreen.tsx
│   │   ├── EventFormScreen.tsx
│   │   └── ScenarioRunnerScreen.tsx
│   ├── state/              # Zustand stores
│   │   ├── caregiver-store.ts
│   │   ├── event-store.ts
│   │   └── use-offline.ts
│   ├── sync/               # Sync engine
│   │   └── sync-engine.ts
│   └── utils/              # Utilities
│       ├── conflict-resolution.ts
│       └── time.ts
├── package.json
├── tsconfig.json
└── README.md
```

## 📊 Database Schema

### Tables

1. **events**
   - `id` (TEXT PRIMARY KEY)
   - `caregiverId` (TEXT)
   - `type` (TEXT: 'feed' | 'diaper' | 'sleep')
   - `startISO` (TEXT)
   - `endISO` (TEXT, nullable)
   - `notes` (TEXT, nullable)
   - `version` (INTEGER)
   - `updatedAtISO` (TEXT)
   - `lastModifiedBy` (TEXT)
   - `deleted` (INTEGER, 0 or 1)

2. **operations** (append-only log)
   - `opId` (TEXT PRIMARY KEY)
   - `tsISO` (TEXT)
   - `actorId` (TEXT)
   - `kind` (TEXT: 'create' | 'update' | 'delete')
   - `entityId` (TEXT)
   - `patch` (TEXT, JSON)
   - `baseVersion` (INTEGER, nullable)
   - `synced` (INTEGER, 0 or 1)

3. **server_state**
   - `id` (TEXT PRIMARY KEY, default 'singleton')
   - `lastServerVersion` (INTEGER)
   - `updatedAtISO` (TEXT)

## 🔄 Sync Flow

### Offline Queue

1. User creates/updates/deletes an event
2. Operation is immediately applied locally (optimistic UI)
3. Operation is appended to `operations` table with `synced = 0`
4. UI updates immediately

### Sync Process

When online and sync is triggered:

1. **Fetch Pending Operations**: Get all operations where `synced = 0`
2. **Get Server State**: Read `lastServerVersion` from local `server_state`
3. **Send to Server**: Batch send operations with `clientBaseVersion`
4. **Server Response**:
   - `appliedOps`: Operations successfully applied
   - `rejectedOps`: Operations rejected (e.g., stale base version)
   - `serverEvents`: Current server state
   - `serverVersion`: New server version
5. **Merge Logic**:
   - For each server event, check if local version exists
   - If exists, apply conflict resolution
   - If not, insert server event
6. **Update Local State**:
   - Mark applied operations as `synced = 1`
   - Update `server_state.lastServerVersion`
   - Refresh local events

### Conflict Resolution Policy

**Last Write Wins (LWW) with Deterministic Tie-Breaking**

Order of precedence:

1. **Version Comparison**: Higher version wins
2. **Timestamp Comparison**: Newer `updatedAtISO` wins
   - If timestamps within ±5 minutes (clock skew), use lexicographic comparison of `lastModifiedBy`
3. **Lexicographic Comparison**: If versions and timestamps are equal, alphabetically first `lastModifiedBy` wins

**Special Rule**: Deletes (tombstones) always override updates, regardless of version/timestamp.

### Handling Edge Cases

- **Stale Base Version**: If server rejects all operations, fetch full server state and merge, then re-apply local operations
- **Out-of-Order Operations**: Operations are deduplicated by `opId` on server
- **Clock Skew**: ±5 minute tolerance with lexicographic fallback
- **Network Failures**: Exponential backoff retry (max 5 retries)

## 🧪 Testing & Logging

### Logger

The app includes a comprehensive logging system for testing and debugging:

- **Access Logger**: Tap "View Logger" button in Scenario Runner screen
- **Log Categories**: SYNC, CONFLICT, OPERATION, DB, EVENT
- **Log Levels**: debug, info, warn, error
- **Filter Logs**: By category or level
- **Export Logs**: Export as JSON for analysis

### Scenario Runner

The app includes an in-app scenario runner that demonstrates conflict resolution:

1. Creates Event X
2. Simulates Caregiver A going offline → edits notes="A change"
3. Simulates Caregiver B (online) → edits same field notes="B change"
4. Brings A online → runs sync
5. Shows deterministic conflict resolution with merge badge

Access via the "Scenario" button in the header.

## 🚀 Setup Instructions

### Prerequisites

- Node.js 18+ and npm/yarn
- Expo CLI: `npm install -g expo-cli`
- iOS Simulator (Mac) or Android Emulator

### Installation

1. **Install Dependencies**
   ```bash
   npm install
   ```

2. **Start Development Server**
   ```bash
   npm start
   ```

3. **Run on Platform**
   - Press `i` for iOS simulator
   - Press `a` for Android emulator
   - Scan QR code with Expo Go app on physical device

### First Run

1. The app will automatically initialize:
   - SQLite database with schema
   - Two default caregivers (Caregiver A and Caregiver B)
   - Server state tracking

2. **Select a Caregiver**: Tap "Select Caregiver" in header

3. **Create Events**: Tap "+" button to create feed/diaper/sleep events

4. **Test Offline Mode**: Toggle "Offline Mode" switch to simulate network disconnection

5. **Run Scenario**: Tap "Scenario" button to test conflict resolution

## 📱 UI Components

### Screens

1. **Activity Feed** (`app/index.tsx`)
   - Chronological list of events
   - Pull-to-refresh to sync
   - Merge badges on conflicted events
   - Offline toggle in header
   - Queue indicator showing pending operations

2. **Caregiver Switcher** (`app/caregiver-switcher.tsx`)
   - List of all caregivers
   - Current selection highlighted

3. **Event Form** (`app/event-form.tsx`)
   - Create or edit events
   - Type selection (feed/diaper/sleep)
   - Start/end time inputs
   - Notes field

4. **Event Detail Modal**
   - Full event details
   - Last modified by, version, timestamps
   - Conflict resolution details
   - Edit and delete actions

5. **Scenario Runner** (`app/scenario-runner.tsx`)
   - One-button scenario execution
   - Real-time logs
   - Conflict resolution demonstration

## 🔍 Testing

### Unit Tests

Comprehensive unit tests are available for all scenarios:

```bash
npm test              # Run all tests
npm run test:watch    # Watch mode
npm run test:coverage # With coverage report
```

### Required Tests (All Implemented)

1. ✅ **Offline Entry** → Optimistic UI + queued ops
2. ✅ **Sync** → No duplicates (opId de-dup)
3. ✅ **Conflict Resolution** → Deterministic merge
4. ✅ **Delete vs Update Race** → Tombstone wins
5. ✅ **Out-of-Order Operations** → opId deduplication
6. ✅ **Clock Skew ±5m** → Lexicographic fallback
7. ✅ **Kill & Relaunch** → Persistence preserved (SQLite)
8. ✅ **Corrupted Store** → Safe reset
9. ✅ **200 Events + 100 Ops** → Fast initial render (< 500ms with FlatList)

## 🎨 Known Limitations

1. **Mock API**: The cloud API is in-memory and resets on app restart. In production, replace with real API.
2. **Device ID**: Currently uses UUID-based device IDs. In production, use `expo-device` for real device identifiers.
3. **Conflict Detection**: Currently shows merge badges based on version > 1. Full conflict detection requires server comparison.
4. **Error Recovery**: Basic error handling. Production should include retry queues and error reporting.
5. **Performance**: For 1000+ events, consider pagination and virtualization optimizations.

## 📝 Data Models

```typescript
export type EventType = 'feed' | 'diaper' | 'sleep';

export interface Caregiver {
  id: string;
  name: string;
  deviceId: string;
}

export interface CareEvent {
  id: string;
  caregiverId: string;
  type: EventType;
  startISO: string;
  endISO?: string;
  notes?: string;
  version: number;
  updatedAtISO: string;
  lastModifiedBy: string;
  deleted?: boolean;
}

export interface Operation {
  opId: string;
  tsISO: string;
  actorId: string;
  kind: 'create' | 'update' | 'delete';
  entityId: string;
  patch?: Partial<CareEvent>;
  baseVersion?: number;
}
```

## 🔧 Development

### Key Files

- **Sync Engine**: `src/sync/sync-engine.ts` - Core sync logic
- **Conflict Resolution**: `src/utils/conflict-resolution.ts` - LWW algorithm
- **Database**: `src/db/database.ts` - All DB operations
- **Mock API**: `src/api/mock-cloud-api.ts` - Simulated server

### Adding Features

1. **New Event Type**: Add to `EventType` in `src/models/types.ts`
2. **New Screen**: Create in `src/screens/` and add route in `app/`
3. **New Store**: Create Zustand store in `src/state/`

## 📄 License

This project is created for educational/demonstration purposes.

---

**Built with ❤️ using Expo, React Native, TypeScript, and SQLite**

