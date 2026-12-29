import { isDeepStrictEqual } from 'node:util';
import Database from 'better-sqlite3';
import { evaluateFlag } from '../core/evaluator.js';
import { evaluateRolloutGate } from '../core/gate.js';
import { analyzeExperiment } from '../core/stats.js';
import type {
  Assignment,
  AuditEntry,
  EvaluationIdentity,
  Experiment,
  FeatureFlag,
  MetricEvent,
  Overview,
} from '../core/types.js';
import {
  commandPaletteExperiment,
  eventsFor,
  experimentFlag,
  outcomeFor,
  rolloutFlag,
} from './seed.js';

interface CountRow { count: number }
interface JsonRow { data_json: string }
interface AssignmentRow {
  experiment_id: string;
  subject_key: string;
  variant: string;
  flag_version: number;
  assigned_at: string;
}
interface EventRow {
  event_id: string;
  experiment_id: string;
  subject_key: string;
  kind: MetricEvent['kind'];
  value: number;
  occurred_at: string;
}
interface AuditRow {
  id: number;
  action: string;
  actor: string;
  detail_json: string;
  created_at: string;
}

function assignmentFrom(row: AssignmentRow): Assignment {
  return {
    experimentId: row.experiment_id,
    subjectKey: row.subject_key,
    variant: row.variant,
    flagVersion: row.flag_version,
    assignedAt: row.assigned_at,
  };
}

function eventFrom(row: EventRow): MetricEvent {
  return {
    eventId: row.event_id,
    experimentId: row.experiment_id,
    subjectKey: row.subject_key,
    kind: row.kind,
    value: row.value,
    occurredAt: row.occurred_at,
  };
}

export class Conflict extends Error {}

export class CohortlineStore {
  private readonly db: Database.Database;
  private readonly listeners = new Set<(flag: FeatureFlag) => void>();

  constructor(path = ':memory:') {
    this.db = new Database(path);
    this.db.pragma('foreign_keys = ON');
    if (path !== ':memory:') this.db.pragma('journal_mode = WAL');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS flags (
        flag_key TEXT PRIMARY KEY,
        data_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS experiments (
        experiment_id TEXT PRIMARY KEY,
        data_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS assignments (
        experiment_id TEXT NOT NULL,
        subject_key TEXT NOT NULL,
        variant TEXT NOT NULL,
        flag_version INTEGER NOT NULL,
        assigned_at TEXT NOT NULL,
        PRIMARY KEY (experiment_id, subject_key)
      );
      CREATE TABLE IF NOT EXISTS metric_events (
        event_id TEXT PRIMARY KEY,
        experiment_id TEXT NOT NULL,
        subject_key TEXT NOT NULL,
        kind TEXT NOT NULL,
        value REAL NOT NULL,
        occurred_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_experiment ON metric_events(experiment_id, subject_key);
      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        actor TEXT NOT NULL,
        detail_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS counters (
        counter_key TEXT PRIMARY KEY,
        value INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO counters(counter_key, value) VALUES ('duplicates_rejected', 0);
    `);
  }

  seedDemo(): void {
    const existing = this.db.prepare('SELECT COUNT(*) AS count FROM flags').get() as CountRow;
    if (existing.count > 0) return;
    const insertFlag = this.db.prepare('INSERT INTO flags(flag_key, data_json) VALUES (?, ?)');
    const insertExperiment = this.db.prepare(
      'INSERT INTO experiments(experiment_id, data_json) VALUES (?, ?)',
    );
    const insertAssignment = this.db.prepare(`
      INSERT INTO assignments(experiment_id, subject_key, variant, flag_version, assigned_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    const insertEvent = this.db.prepare(`
      INSERT INTO metric_events(event_id, experiment_id, subject_key, kind, value, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertAudit = this.db.prepare(`
      INSERT INTO audit_log(action, actor, detail_json, created_at) VALUES (?, ?, ?, ?)
    `);

    this.db.transaction(() => {
      insertFlag.run(experimentFlag.key, JSON.stringify(experimentFlag));
      insertFlag.run(rolloutFlag.key, JSON.stringify(rolloutFlag));
      insertExperiment.run(commandPaletteExperiment.id, JSON.stringify(commandPaletteExperiment));
      insertAudit.run(
        'experiment.started',
        'brian@forge',
        JSON.stringify({ experimentId: commandPaletteExperiment.id, rolloutBps: 500 }),
        '2026-08-18T14:00:00.000Z',
      );
      insertAudit.run(
        'rollout.advanced',
        'release-bot',
        JSON.stringify({ flagKey: experimentFlag.key, fromBps: 2_500, toBps: 5_000, gates: 'clear' }),
        '2026-08-29T18:42:00.000Z',
      );
      insertAudit.run(
        'flag.updated',
        'brian@forge',
        JSON.stringify({ flagKey: rolloutFlag.key, rule: 'Approved regional cohort' }),
        '2026-08-30T13:18:00.000Z',
      );

      let assigned = 0;
      for (let index = 1; index <= 14_000 && assigned < 6_200; index += 1) {
        const subjectKey = `subject_${String(index).padStart(5, '0')}`;
        const evaluation = evaluateFlag(experimentFlag, { key: subjectKey, attributes: {} });
        if (evaluation.reason !== 'rollout') continue;
        assigned += 1;
        const assignedAt = new Date(Date.parse('2026-08-18T14:00:00.000Z') + assigned * 108_000).toISOString();
        insertAssignment.run(
          commandPaletteExperiment.id,
          subjectKey,
          evaluation.variantKey,
          experimentFlag.version,
          assignedAt,
        );
        const outcome = outcomeFor(subjectKey, evaluation.variantKey);
        for (const event of eventsFor(outcome, commandPaletteExperiment.id)) {
          insertEvent.run(
            event.eventId,
            event.experimentId,
            event.subjectKey,
            event.kind,
            event.value,
            event.occurredAt,
          );
        }
      }
    })();
  }

  close(): void {
    this.db.close();
  }

  getFlags(): FeatureFlag[] {
    const rows = this.db.prepare('SELECT data_json FROM flags ORDER BY flag_key').all() as JsonRow[];
    return rows.map((row) => JSON.parse(row.data_json) as FeatureFlag);
  }

  getFlag(key: string): FeatureFlag | undefined {
    const row = this.db.prepare('SELECT data_json FROM flags WHERE flag_key = ?').get(key) as JsonRow | undefined;
    return row ? JSON.parse(row.data_json) as FeatureFlag : undefined;
  }

  getExperiment(id: string): Experiment | undefined {
    const row = this.db.prepare('SELECT data_json FROM experiments WHERE experiment_id = ?').get(id) as JsonRow | undefined;
    return row ? JSON.parse(row.data_json) as Experiment : undefined;
  }

  getAssignments(experimentId: string): Assignment[] {
    const rows = this.db.prepare(
      'SELECT experiment_id, subject_key, variant, flag_version, assigned_at FROM assignments WHERE experiment_id = ?',
    ).all(experimentId) as AssignmentRow[];
    return rows.map(assignmentFrom);
  }

  getEvents(experimentId: string): MetricEvent[] {
    const rows = this.db.prepare(`
      SELECT event_id, experiment_id, subject_key, kind, value, occurred_at
      FROM metric_events WHERE experiment_id = ?
    `).all(experimentId) as EventRow[];
    return rows.map(eventFrom);
  }

  evaluate(flagKey: string, identity: EvaluationIdentity) {
    const flag = this.getFlag(flagKey);
    if (!flag) throw new Conflict('Unknown flag.');
    return evaluateFlag(flag, identity);
  }

  assign(experimentId: string, identity: EvaluationIdentity) {
    const experiment = this.getExperiment(experimentId);
    if (!experiment) throw new Conflict('Unknown experiment.');
    const flag = this.getFlags().find((item) => item.id === experiment.flagId);
    if (!flag) throw new Error(`Experiment ${experimentId} has no flag.`);
    const existing = this.db.prepare(`
      SELECT experiment_id, subject_key, variant, flag_version, assigned_at
      FROM assignments WHERE experiment_id = ? AND subject_key = ?
    `).get(experimentId, identity.key) as AssignmentRow | undefined;
    const evaluation = evaluateFlag(flag, identity);
    if (existing) return { evaluation, assignment: assignmentFrom(existing), sticky: true };
    if (evaluation.reason !== 'rollout') return { evaluation, assignment: null, sticky: false };
    const assignment: Assignment = {
      experimentId,
      subjectKey: identity.key,
      variant: evaluation.variantKey,
      flagVersion: evaluation.flagVersion,
      assignedAt: new Date().toISOString(),
    };
    this.db.prepare(`
      INSERT OR IGNORE INTO assignments(experiment_id, subject_key, variant, flag_version, assigned_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      assignment.experimentId,
      assignment.subjectKey,
      assignment.variant,
      assignment.flagVersion,
      assignment.assignedAt,
    );
    return { evaluation, assignment, sticky: false };
  }

  ingestEvents(events: MetricEvent[]): { accepted: number; duplicates: number } {
    const insert = this.db.prepare(`
      INSERT OR IGNORE INTO metric_events(event_id, experiment_id, subject_key, kind, value, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const assignment = this.db.prepare('SELECT 1 FROM assignments WHERE experiment_id = ? AND subject_key = ?');
    const previous = this.db.prepare('SELECT * FROM metric_events WHERE event_id = ?');
    let accepted = 0;
    let duplicates = 0;
    this.db.transaction(() => {
      for (const event of events) {
        if (!assignment.get(event.experimentId, event.subjectKey)) {
          throw new Conflict('A metric requires a matching experiment assignment.');
        }
        const result = insert.run(
          event.eventId,
          event.experimentId,
          event.subjectKey,
          event.kind,
          event.value,
          event.occurredAt,
        );
        if (result.changes === 1) accepted += 1;
        else {
          const row = previous.get(event.eventId) as EventRow | undefined;
          if (!row || !isDeepStrictEqual(eventFrom(row), event)) {
            throw new Conflict('Metric ID already used for another event.');
          }
          duplicates += 1;
        }
      }
      if (duplicates > 0) {
        this.db.prepare(`
          UPDATE counters SET value = value + ? WHERE counter_key = 'duplicates_rejected'
        `).run(duplicates);
      }
    })();
    return { accepted, duplicates };
  }

  updateRollout(flagKey: string, rolloutBps: number, actor: string, expectedVersion?: number): FeatureFlag {
    const flag = this.getFlag(flagKey);
    if (!flag) throw new Conflict('Unknown flag.');
    const previous = flag.rolloutBps;
    const updated: FeatureFlag = {
      ...flag,
      rolloutBps,
      version: flag.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.db.transaction(() => {
      const result = this.db.prepare(`
        UPDATE flags SET data_json = ? WHERE flag_key = ? AND json_extract(data_json, '$.version') = ?
      `).run(JSON.stringify(updated), flagKey, expectedVersion ?? flag.version);
      if (!result.changes || (expectedVersion !== undefined && flag.version !== expectedVersion)) {
        throw new Conflict('The rollout changed. Refresh the flag before applying a new boundary.');
      }
      const experiment = this.getExperiment(commandPaletteExperiment.id);
      if (experiment?.flagId === flag.id) {
        const updatedExperiment = { ...experiment, currentRolloutBps: rolloutBps };
        this.db.prepare('UPDATE experiments SET data_json = ? WHERE experiment_id = ?')
          .run(JSON.stringify(updatedExperiment), experiment.id);
      }
      this.db.prepare(`
        INSERT INTO audit_log(action, actor, detail_json, created_at) VALUES (?, ?, ?, ?)
      `).run(
        'rollout.updated',
        actor,
        JSON.stringify({ flagKey, fromBps: previous, toBps: rolloutBps, version: updated.version }),
        updated.updatedAt,
      );
    })();
    for (const listener of this.listeners) listener(updated);
    return updated;
  }

  subscribe(listener: (flag: FeatureFlag) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getAudit(): AuditEntry[] {
    const rows = this.db.prepare(`
      SELECT id, action, actor, detail_json, created_at FROM audit_log ORDER BY id DESC LIMIT 12
    `).all() as AuditRow[];
    return rows.map((row) => ({
      id: row.id,
      action: row.action,
      actor: row.actor,
      detail: JSON.parse(row.detail_json) as Record<string, unknown>,
      createdAt: row.created_at,
    }));
  }

  overview(): Overview {
    const experiment = this.getExperiment(commandPaletteExperiment.id);
    if (!experiment) throw new Error('Seeded experiment is unavailable.');
    const assignments = this.getAssignments(experiment.id);
    const events = this.getEvents(experiment.id);
    const report = analyzeExperiment(experiment, assignments, events);
    const duplicateRow = this.db.prepare(
      "SELECT value AS count FROM counters WHERE counter_key = 'duplicates_rejected'",
    ).get() as CountRow;
    return {
      project: 'Northstar product platform',
      environment: 'production',
      flags: this.getFlags(),
      report,
      gate: evaluateRolloutGate(report),
      audit: this.getAudit(),
      traffic: {
        assignments: assignments.length,
        events: events.length,
        duplicatesRejected: duplicateRow.count,
      },
    };
  }
}
