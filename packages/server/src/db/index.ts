import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { createLogger } from '../lib/logger.js';
import { SCHEMA_STATEMENTS } from './schema.js';
const log = createLogger('db');
let instance: DatabaseSync | null = null;
export function getDb(): DatabaseSync {
    if (instance)
        return instance;
    mkdirSync(dirname(config.sqlitePath), { recursive: true });
    const db = new DatabaseSync(config.sqlitePath);
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = NORMAL');
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec('PRAGMA foreign_keys = ON');
    for (const statement of SCHEMA_STATEMENTS) {
        db.exec(statement);
    }
    instance = db;
    log.info(`SQLite 就绪: ${config.sqlitePath}`);
    return db;
}
export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
    const db = getDb();
    db.exec('BEGIN');
    try {
        const result = fn(db);
        db.exec('COMMIT');
        return result;
    }
    catch (error) {
        try {
            db.exec('ROLLBACK');
        }
        catch {
        }
        throw error;
    }
}
export function closeDb(): void {
    if (!instance)
        return;
    try {
        instance.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        instance.close();
    }
    finally {
        instance = null;
    }
}
