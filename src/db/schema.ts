export const SCHEMA_VERSION = 1;

export const CREATE_EVENTS_TABLE = `
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    caregiverId TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('feed', 'diaper', 'sleep')),
    startISO TEXT NOT NULL,
    endISO TEXT,
    notes TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    updatedAtISO TEXT NOT NULL,
    lastModifiedBy TEXT NOT NULL,
    deleted INTEGER DEFAULT 0
  );
`;

export const CREATE_OPERATIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS operations (
    opId TEXT PRIMARY KEY,
    tsISO TEXT NOT NULL,
    actorId TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('create', 'update', 'delete')),
    entityId TEXT NOT NULL,
    patch TEXT,
    baseVersion INTEGER,
    synced INTEGER DEFAULT 0
  );
`;

export const CREATE_SERVER_STATE_TABLE = `
  CREATE TABLE IF NOT EXISTS server_state (
    id TEXT PRIMARY KEY DEFAULT 'singleton',
    lastServerVersion INTEGER NOT NULL DEFAULT 0,
    updatedAtISO TEXT NOT NULL
  );
`;

export const CREATE_INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_events_caregiver ON events(caregiverId);',
  'CREATE INDEX IF NOT EXISTS idx_events_type ON events(type);',
  'CREATE INDEX IF NOT EXISTS idx_events_deleted ON events(deleted);',
  'CREATE INDEX IF NOT EXISTS idx_operations_synced ON operations(synced);',
  'CREATE INDEX IF NOT EXISTS idx_operations_entity ON operations(entityId);',
];

