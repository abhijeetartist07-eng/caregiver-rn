import * as SQLite from 'expo-sqlite';
import {
    CREATE_EVENTS_TABLE,
    CREATE_OPERATIONS_TABLE,
    CREATE_SERVER_STATE_TABLE,
    CREATE_INDEXES,
    SCHEMA_VERSION,
} from './schema';
import type { CareEvent, Operation, ServerState } from '../models/types';
import { logger } from '../utils/logger';

let db: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let isInitializing = false;
let lastInitError: Error | null = null;
let lastInitTime = 0;
let corruptionDetected = false; // Flag to prevent repeated corruption messages
const INIT_RETRY_DELAY = 1000; // 1 second delay before retry after failure

export const getDatabase = async (): Promise<SQLite.SQLiteDatabase> => {
    // Return existing database if available
    if (db) return db;

    // If initialization is in progress, wait for it
    if (initPromise) {
        try {
            return await initPromise;
        } catch (error) {
            // If initialization failed, we'll retry below
            initPromise = null;
        }
    }

    // Prevent concurrent initialization attempts
    if (isInitializing) {
        // Wait a bit and retry (with max retries to prevent infinite loop)
        let retries = 0;
        while (isInitializing && retries < 50) {
            await new Promise(resolve => setTimeout(resolve, 100));
            retries++;
        }
        if (isInitializing) {
            throw new Error('Database initialization timeout - another process is initializing');
        }
        // Retry after waiting
        return getDatabase();
    }

    // If we recently failed, wait before retrying
    const now = Date.now();
    if (lastInitError && (now - lastInitTime) < INIT_RETRY_DELAY) {
        await new Promise(resolve => setTimeout(resolve, INIT_RETRY_DELAY - (now - lastInitTime)));
    }

    // Start initialization
    isInitializing = true;
    lastInitTime = now;
    initPromise = (async () => {
        try {
            logger.db('Opening database...');
            
            // Open new database connection
            db = await SQLite.openDatabaseAsync('baby_sync.db');

            if (!db) {
                throw new Error('Failed to open database');
            }

            logger.db('Database opened, running migrations...');
            
            // Run migrations one at a time to avoid issues
            try {
                await db.execAsync(CREATE_EVENTS_TABLE);
                await db.execAsync(CREATE_OPERATIONS_TABLE);
                await db.execAsync(CREATE_SERVER_STATE_TABLE);
                
                // Run indexes one at a time
                for (const indexSQL of CREATE_INDEXES) {
                    await db.execAsync(indexSQL);
                }
                
                logger.db('Migrations completed successfully');
            } catch (error: any) {
                // Check if this is a corruption error
                const errorMessage = (error?.message || '').toLowerCase();
                const errorString = JSON.stringify(error || {}).toLowerCase();
                const errorCause = (error?.cause?.message || '').toLowerCase();
                const fullErrorText = `${errorMessage} ${errorString} ${errorCause}`.toLowerCase();
                
                const isCorruption = 
                    fullErrorText.includes('no such column') ||
                    fullErrorText.includes('no such table') ||
                    fullErrorText.includes('caregiverid') ||
                    fullErrorText.includes('syntax error') ||
                    fullErrorText.includes('corrupted');
                
                if (isCorruption && !corruptionDetected) {
                    // Log corruption only once
                    corruptionDetected = true;
                    logger.error('DB', 'Database corruption detected during migration');
                    // Mark as corruption for dialog to show
                    lastInitError = new Error('Database corruption detected');
                } else if (!corruptionDetected) {
                    // Only log non-corruption errors if corruption not already detected
                    logger.error('DB', 'Migration failed', error);
                    lastInitError = error as Error;
                } else {
                    // Corruption already detected, don't log again
                    lastInitError = new Error('Database corruption detected');
                }
                
                // Close the database connection on error
                try {
                    if (db) {
                        await db.closeAsync();
                    }
                } catch (e) {
                    // Ignore close errors
                }
                db = null;
                throw lastInitError;
            }

            // Initialize server_state if empty (use INSERT OR IGNORE to avoid constraint errors)
            try {
                await db.runAsync(
                    `INSERT OR IGNORE INTO server_state (id, lastServerVersion, updatedAtISO) 
             VALUES ('singleton', 0, ?)`,
                    [new Date().toISOString()]
                );
            } catch (error: any) {
                // Log but don't fail initialization if server_state already exists
                logger.error('DB', 'Failed to initialize server_state (may already exist)', error);
            }

            logger.db('Database initialization complete');
            lastInitError = null;
            isInitializing = false;
            return db;
        } catch (error) {
            logger.error('DB', 'Database initialization failed', error);
            lastInitError = error as Error;
            isInitializing = false;
            initPromise = null;
            db = null;
            throw error;
        }
    })();

    return initPromise;
};

export const closeDatabase = async () => {
    if (db) {
        await db.closeAsync();
        db = null;
        initPromise = null;
    }
};

// Reset database state (for testing)
export const resetDatabase = () => {
    db = null;
    initPromise = null;
    corruptionDetected = false; // Reset corruption flag
};

// Check if database is corrupted
export const checkDatabaseCorruption = async (): Promise<boolean> => {
    // If corruption already detected, return true without checking again
    if (corruptionDetected) {
        return true;
    }
    
    try {
        const database = await getDatabase();
        if (!database) return true;
        
        // Try to query events table to check if database structure is valid
        try {
            await database.getAllAsync('SELECT COUNT(*) FROM events');
            // Also check operations table
            await database.getAllAsync('SELECT COUNT(*) FROM operations');
            // Also check server_state table
            await database.getAllAsync('SELECT COUNT(*) FROM server_state');
            return false; // Database is accessible and structure is valid
        } catch (error: any) {
            // If query fails, database structure might be corrupted
            if (!corruptionDetected) {
                corruptionDetected = true;
                logger.error('DB', 'Database structure check failed - corruption detected');
            }
            return true;
        }
    } catch (error: any) {
        if (!corruptionDetected) {
            corruptionDetected = true;
            logger.error('DB', 'Database corruption detected');
        }
        return true; // Database is corrupted
    }
};

// Safely reset database by deleting and recreating
export const safeResetDatabase = async (): Promise<void> => {
    try {
        logger.info('DB', 'Starting safe database reset...');
        
        // Close existing connection
        await closeDatabase();
        
        // Reset corruption flag
        corruptionDetected = false;
        
        // Delete database file
        try {
            await SQLite.deleteDatabaseAsync('baby_sync.db');
            logger.info('DB', 'Database file deleted');
        } catch (error: any) {
            // If delete fails, try to drop tables
            logger.warn('DB', 'Could not delete database file, trying to drop tables');
            try {
                const tempDb = await SQLite.openDatabaseAsync('baby_sync.db');
                await tempDb.execAsync('DROP TABLE IF EXISTS events');
                await tempDb.execAsync('DROP TABLE IF EXISTS operations');
                await tempDb.execAsync('DROP TABLE IF EXISTS server_state');
                await tempDb.closeAsync();
            } catch (e) {
                logger.error('DB', 'Failed to drop tables');
            }
        }
        
        // Reset state
        resetDatabase();
        
        // Reinitialize database
        await getDatabase();
        
        logger.info('DB', 'Database reset complete');
    } catch (error: any) {
        logger.error('DB', 'Safe reset failed', error);
        throw error;
    }
};

// Event operations
export const insertEvent = async (event: CareEvent): Promise<void> => {
    const database = await getDatabase();
    await database.runAsync(
        `INSERT OR REPLACE INTO events 
     (id, caregiverId, type, startISO, endISO, notes, version, updatedAtISO, lastModifiedBy, deleted)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            event.id,
            event.caregiverId,
            event.type,
            event.startISO,
            event.endISO || null,
            event.notes || null,
            event.version,
            event.updatedAtISO,
            event.lastModifiedBy,
            event.deleted ? 1 : 0,
        ]
    );
};

export const updateEvent = async (event: Partial<CareEvent> & { id: string }): Promise<void> => {
    const database = await getDatabase();
    const updates: string[] = [];
    const values: any[] = [];

    if (event.caregiverId !== undefined) {
        updates.push('caregiverId = ?');
        values.push(event.caregiverId);
    }
    if (event.type !== undefined) {
        updates.push('type = ?');
        values.push(event.type);
    }
    if (event.startISO !== undefined) {
        updates.push('startISO = ?');
        values.push(event.startISO);
    }
    if (event.endISO !== undefined) {
        updates.push('endISO = ?');
        values.push(event.endISO);
    }
    if (event.notes !== undefined) {
        updates.push('notes = ?');
        values.push(event.notes);
    }
    if (event.version !== undefined) {
        updates.push('version = ?');
        values.push(event.version);
    }
    if (event.updatedAtISO !== undefined) {
        updates.push('updatedAtISO = ?');
        values.push(event.updatedAtISO);
    }
    if (event.lastModifiedBy !== undefined) {
        updates.push('lastModifiedBy = ?');
        values.push(event.lastModifiedBy);
    }
    if (event.deleted !== undefined) {
        updates.push('deleted = ?');
        values.push(event.deleted ? 1 : 0);
    }

    values.push(event.id);
    await database.runAsync(
        `UPDATE events SET ${updates.join(', ')} WHERE id = ?`,
        values
    );
};

export const getEvent = async (id: string): Promise<CareEvent | null> => {
    try {
        const database = await getDatabase();
        if (!database) {
            console.error('Database is null');
            return null;
        }

        const statement = await database.prepareAsync(`SELECT * FROM events WHERE id = ?`);
        const result = await statement.executeAsync([id]);
        const row = await result.getFirstAsync() as any;
        await statement.finalizeAsync();

        if (!row) return null;

        return {
            id: row.id,
            caregiverId: row.caregiverId,
            type: row.type,
            startISO: row.startISO,
            endISO: row.endISO || undefined,
            notes: row.notes || undefined,
            version: row.version,
            updatedAtISO: row.updatedAtISO,
            lastModifiedBy: row.lastModifiedBy,
            deleted: row.deleted === 1,
        };
    } catch (error) {
        console.error('Error getting event:', error);
        return null;
    }
};

export const getAllEvents = async (includeDeleted = false): Promise<CareEvent[]> => {
    try {
        const database = await getDatabase();
        if (!database) {
            console.error('Database is null');
            return [];
        }

        const query = includeDeleted
            ? 'SELECT * FROM events ORDER BY startISO DESC'
            : 'SELECT * FROM events WHERE deleted = 0 ORDER BY startISO DESC';

        const statement = await database.prepareAsync(query);
        const result = await statement.executeAsync();
        const rows = await result.getAllAsync() as any[];
        await statement.finalizeAsync();

        return rows.map((row: any) => ({
            id: row.id,
            caregiverId: row.caregiverId,
            type: row.type,
            startISO: row.startISO,
            endISO: row.endISO || undefined,
            notes: row.notes || undefined,
            version: row.version,
            updatedAtISO: row.updatedAtISO,
            lastModifiedBy: row.lastModifiedBy,
            deleted: row.deleted === 1,
        }));
    } catch (error: any) {
        // Check if this is a corruption error
        const errorMessage = (error?.message || '').toLowerCase();
        if ((errorMessage.includes('no such column') || errorMessage.includes('no such table')) && !corruptionDetected) {
            corruptionDetected = true;
            logger.error('DB', 'Database corruption detected in getAllEvents');
        } else if (!corruptionDetected) {
            console.error('Error getting all events:', error);
        }
        return [];
    }
};

export const deleteEventSoft = async (id: string): Promise<void> => {
    await updateEvent({ id, deleted: true });
};

// Operation operations
export const insertOperation = async (op: Operation): Promise<void> => {
    const database = await getDatabase();
    await database.runAsync(
        `INSERT OR REPLACE INTO operations 
     (opId, tsISO, actorId, kind, entityId, patch, baseVersion, synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            op.opId,
            op.tsISO,
            op.actorId,
            op.kind,
            op.entityId,
            op.patch ? JSON.stringify(op.patch) : null,
            op.baseVersion || null,
            0,
        ]
    );
};

export const getPendingOperations = async (caregiverId?: string): Promise<Operation[]> => {
    try {
        const database = await getDatabase();
        if (!database) {
            console.error('Database is null');
            return [];
        }

        // Filter by caregiver if provided
        const query = caregiverId 
            ? 'SELECT * FROM operations WHERE synced = 0 AND actorId = ? ORDER BY tsISO ASC'
            : 'SELECT * FROM operations WHERE synced = 0 ORDER BY tsISO ASC';
        
        const statement = await database.prepareAsync(query);
        const result = caregiverId 
            ? await statement.executeAsync([caregiverId])
            : await statement.executeAsync();
        const rows = await result.getAllAsync() as any[];
        await statement.finalizeAsync();

        return rows.map((row: any) => ({
            opId: row.opId,
            tsISO: row.tsISO,
            actorId: row.actorId,
            kind: row.kind,
            entityId: row.entityId,
            patch: row.patch ? JSON.parse(row.patch) : undefined,
            baseVersion: row.baseVersion || undefined,
            synced: row.synced === 1,
        }));
    } catch (error: any) {
        // Check if this is a corruption error
        const errorMessage = (error?.message || '').toLowerCase();
        if ((errorMessage.includes('no such column') || errorMessage.includes('no such table')) && !corruptionDetected) {
            corruptionDetected = true;
            logger.error('DB', 'Database corruption detected in getPendingOperations');
        } else if (!corruptionDetected) {
            console.error('Error getting pending operations:', error);
        }
        return [];
    }
};

export const markOperationSynced = async (opId: string): Promise<void> => {
    const database = await getDatabase();
    await database.runAsync(
        'UPDATE operations SET synced = 1 WHERE opId = ?',
        [opId]
    );
};

export const getAllOperations = async (): Promise<Operation[]> => {
    try {
        const database = await getDatabase();
        if (!database) {
            console.error('Database is null');
            return [];
        }

        const statement = await database.prepareAsync('SELECT * FROM operations ORDER BY tsISO ASC');
        const result = await statement.executeAsync();
        const rows = await result.getAllAsync() as any[];
        await statement.finalizeAsync();

        return rows.map((row: any) => ({
            opId: row.opId,
            tsISO: row.tsISO,
            actorId: row.actorId,
            kind: row.kind,
            entityId: row.entityId,
            patch: row.patch ? JSON.parse(row.patch) : undefined,
            baseVersion: row.baseVersion || undefined,
            synced: row.synced === 1,
        }));
    } catch (error) {
        console.error('Error getting all operations:', error);
        return [];
    }
};

export const getOperation = async (opId: string): Promise<Operation | null> => {
    try {
        const database = await getDatabase();
        if (!database) {
            console.error('Database is null');
            return null;
        }

        const statement = await database.prepareAsync('SELECT * FROM operations WHERE opId = ?');
        const result = await statement.executeAsync([opId]);
        const row = await result.getFirstAsync() as any;
        await statement.finalizeAsync();

        if (!row) return null;

        return {
            opId: row.opId,
            tsISO: row.tsISO,
            actorId: row.actorId,
            kind: row.kind,
            entityId: row.entityId,
            patch: row.patch ? JSON.parse(row.patch) : undefined,
            baseVersion: row.baseVersion || undefined,
            synced: row.synced === 1,
        };
    } catch (error) {
        console.error('Error getting operation:', error);
        return null;
    }
};

// Server state operations
export const getServerState = async (): Promise<ServerState | null> => {
    try {
        const database = await getDatabase();
        if (!database) {
            console.error('Database is null');
            return null;
        }

        const statement = await database.prepareAsync('SELECT * FROM server_state WHERE id = ?');
        const result = await statement.executeAsync(['singleton']);
        const row = await result.getFirstAsync() as any;
        await statement.finalizeAsync();

        if (!row) return null;

        return {
            id: row.id,
            lastServerVersion: row.lastServerVersion,
            updatedAtISO: row.updatedAtISO,
        };
    } catch (error) {
        console.error('Error getting server state:', error);
        return null;
    }
};

export const updateServerState = async (lastServerVersion: number): Promise<void> => {
    const database = await getDatabase();
    await database.runAsync(
        `UPDATE server_state SET lastServerVersion = ?, updatedAtISO = ? WHERE id = ?`,
        [lastServerVersion, new Date().toISOString(), 'singleton']
    );
};

