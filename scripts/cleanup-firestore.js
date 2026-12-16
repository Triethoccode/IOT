#!/usr/bin/env node
'use strict';

/**
 * AeroDry IoT — Công cụ dọn dẹp & chuẩn hóa dữ liệu Cloud Firestore về schema tối giản.
 *
 * Cách dùng:
 *   node scripts/cleanup-firestore.js             (mặc định: dry-run xem trước, không ghi DB)
 *   node scripts/cleanup-firestore.js --apply     (thực thi xóa doc rác & chuẩn hóa field trên Cloud)
 *   node scripts/cleanup-firestore.js --apply --retention-days 30
 */

const fs = require('fs');
const path = require('path');
const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

try {
  require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
} catch (_) {}

const JUNK_ID_PATTERN = /TEST|DUP|DEMO|1762930000|SIM_|RESTART/i;
const LEGACY_DEVICE_IDS = new Set(['sao_01']);

function parseArgs(argv = process.argv.slice(2)) {
  const opts = {
    apply: false,
    retentionDays: Math.max(1, Number(process.env.TELEMETRY_RETENTION_DAYS || 30)),
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--apply') opts.apply = true;
    else if (argv[i] === '--dry-run') opts.apply = false;
    else if (argv[i] === '--retention-days' && argv[i + 1]) {
      opts.retentionDays = Math.max(1, Number(argv[++i]) || 30);
    }
  }
  return opts;
}

function initDb() {
  const candidatePaths = [
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH,
    path.resolve(__dirname, '../nodered_data/firebase_key.json'),
    path.resolve(__dirname, '../serviceAccountKey.json'),
    path.resolve(__dirname, '../firebase_key.json'),
  ].filter(Boolean);

  const keyPath = candidatePaths.find((p) => fs.existsSync(p));
  if (!keyPath) {
    throw new Error('Không tìm thấy file Firebase Service Account Key (firebase_key.json / serviceAccountKey.json).');
  }

  const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
  if (!getApps().length) {
    initializeApp({
      credential: cert(serviceAccount),
      projectId: serviceAccount.project_id || process.env.FIREBASE_PROJECT_ID || 'aerodry-iot',
    });
  }
  return { db: getFirestore(), keyPath, projectId: serviceAccount.project_id };
}

function compactNotificationStatus(ns) {
  if (!ns || typeof ns !== 'object') return { status: 'NOT_REQUIRED' };
  const status = ns.status || 'NOT_REQUIRED';
  if (status === 'NOT_REQUIRED') return { status: 'NOT_REQUIRED' };
  return {
    status,
    push_ok: Boolean(ns.push_ok ?? ns.push?.ok ?? ns.sent),
    email_ok: Boolean(ns.email_ok ?? ns.email?.ok ?? ns.sent),
  };
}

function normalizeUserDoc(d) {
  const assigned = Array.isArray(d.assigned_devices) && d.assigned_devices.length > 0
    ? [...new Set(d.assigned_devices.map((x) => String(x).trim()).filter(Boolean))]
    : (d.device_id ? [String(d.device_id).trim()] : []);

  return {
    email: String(d.email || '').trim().toLowerCase(),
    full_name: String(d.full_name || d.display_name || d.username || 'Khách hàng AeroDry').trim(),
    role: String(d.role || 'customer').trim(),
    assigned_devices: assigned,
    updated_at_ms: Number(d.updated_at_ms || Date.now()),
  };
}

function normalizeDeviceDoc(d) {
  const out = {};
  if (d.owner_email) out.owner_email = String(d.owner_email).trim().toLowerCase();
  out.status = String(d.status || 'ONLINE').trim();
  if (d.pushsafer_device_id) out.pushsafer_device_id = String(d.pushsafer_device_id).trim();
  if (d.wifi && typeof d.wifi === 'object') {
    out.wifi = {
      rssi: Number(d.wifi.rssi ?? 0),
      ip: String(d.wifi.ip || ''),
    };
  }
  if (d.actuators && typeof d.actuators === 'object') {
    out.actuators = {
      control_mode: d.actuators.control_mode || 'AUTO',
      rod_state: d.actuators.rod_state || 'RETRACTED',
      fan_state: d.actuators.fan_state || 'OFF',
      light_mode: d.actuators.light_mode || 'AUTO',
      light_state: d.actuators.light_state || 'OFF',
    };
  }
  if (d.drying && typeof d.drying === 'object') {
    out.drying = {
      batch_id: d.drying.batch_id ?? null,
      total_drying_sec: Number(d.drying.total_drying_sec ?? d.drying.drying_seconds ?? 0),
    };
  }
  if (Number.isFinite(Number(d.last_seen_ms))) {
    out.last_seen_ms = Number(d.last_seen_ms);
  }
  out.updated_at_ms = Number(d.updated_at_ms || Date.now());
  return out;
}

function normalizeTelemetryDoc(docId, d, retentionDays) {
  if (
    d.is_simulation === true ||
    LEGACY_DEVICE_IDS.has(d.device_id) ||
    JUNK_ID_PATTERN.test(docId) ||
    !Number.isFinite(Number(d.timestamp_ms))
  ) {
    return { action: 'DELETE', reason: d.is_simulation ? 'SIMULATION' : (LEGACY_DEVICE_IDS.has(d.device_id) ? 'LEGACY_DEVICE' : 'JUNK_OR_INVALID') };
  }

  const tsMs = Number(d.timestamp_ms);
  const dhtValid = Boolean(d.dht_valid);
  const clean = {
    device_id: String(d.device_id),
    timestamp_ms: tsMs,
    dht_valid: dhtValid,
    temperature_c: dhtValid && d.temperature_c !== null && d.temperature_c !== undefined ? Number(d.temperature_c) : null,
    humidity_pct: dhtValid && d.humidity_pct !== null && d.humidity_pct !== undefined ? Number(d.humidity_pct) : null,
    wet_percent: Number(d.wet_percent ?? 0),
    light_percent: Number(d.light_percent ?? 0),
    rod_state: d.rod_state || 'RETRACTED',
    expire_at: new Date(tsMs + retentionDays * 86400 * 1000),
  };
  return { action: 'NORMALIZE', data: clean };
}

function normalizeSessionDoc(docId, d) {
  if (
    d.is_simulation === true ||
    LEGACY_DEVICE_IDS.has(d.device_id) ||
    JUNK_ID_PATTERN.test(docId) ||
    JUNK_ID_PATTERN.test(String(d.batch_id || ''))
  ) {
    return { action: 'DELETE', reason: 'TEST_OR_SIMULATION' };
  }

  const clean = {
    device_id: String(d.device_id || 'esp32_01'),
    batch_id: String(d.batch_id || 'BATCH_UNKNOWN'),
    session_id: Number(d.session_id || 0),
    status: String(d.status || 'CLOSED'),
    start_time_ms: Number(d.start_time_ms || 0),
    end_time_ms: d.end_time_ms === null || d.end_time_ms === undefined ? null : Number(d.end_time_ms),
    duration_sec: Number(d.duration_sec || 0),
    batch_total_drying_sec: Number(d.batch_total_drying_sec || 0),
    trigger_mode: String(d.trigger_mode || 'AUTO'),
    retract_reason: String(d.retract_reason || 'NONE'),
    interrupted: Boolean(d.interrupted),
    updated_at_ms: Number(d.updated_at_ms || d.end_time_ms || d.start_time_ms || Date.now()),
  };
  return { action: 'NORMALIZE', data: clean };
}

function normalizeEventDoc(docId, d) {
  if (
    d.is_simulation === true ||
    LEGACY_DEVICE_IDS.has(d.device_id) ||
    !d.event_code ||
    JUNK_ID_PATTERN.test(docId) ||
    JUNK_ID_PATTERN.test(String(d.batch_id || ''))
  ) {
    return { action: 'DELETE', reason: !d.event_code ? 'LEGACY_SCHEMA' : 'TEST_OR_LEGACY' };
  }

  const clean = {
    device_id: String(d.device_id || 'esp32_01'),
    timestamp_ms: Number(d.timestamp_ms || Date.now()),
    event_code: String(d.event_code),
    message_vi: String(d.message_vi || ''),
    batch_id: d.batch_id ?? null,
    total_drying_sec: Number(d.total_drying_sec || 0),
    rod_state: String(d.rod_state || 'RETRACTED'),
    notification_status: compactNotificationStatus(d.notification_status),
  };
  return { action: 'NORMALIZE', data: clean };
}

function countDeepFields(obj) {
  if (!obj || typeof obj !== 'object' || obj instanceof Date || Array.isArray(obj)) return 0;
  let total = 0;
  for (const [k, v] of Object.entries(obj)) {
    total += 1;
    if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) && typeof v.toDate !== 'function') {
      total += countDeepFields(v);
    }
  }
  return total;
}

async function commitBatches(db, ops) {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = db.batch();
    for (const op of chunk) {
      if (op.type === 'delete') {
        batch.delete(op.ref);
      } else if (op.type === 'set') {
        batch.set(op.ref, op.data, { merge: false });
      }
    }
    await batch.commit();
  }
}

async function runCleanup(options = parseArgs()) {
  const { db, keyPath, projectId } = initDb();
  const modeLabel = options.apply ? 'APPLY (GHI THẬT LÊN CLOUD)' : 'DRY-RUN (CHỈ XEM TRƯỚC)';
  console.log(`\n=== AERODRY FIRESTORE CLEANUP — ${modeLabel} ===`);
  console.log(`Project: ${projectId} | Key: ${keyPath} | Telemetry TTL: ${options.retentionDays} ngày\n`);

  const ops = [];
  const summary = [];

  const plan = [
    { name: 'users', fn: (_id, d) => ({ action: 'NORMALIZE', data: normalizeUserDoc(d) }) },
    { name: 'devices', fn: (_id, d) => ({ action: 'NORMALIZE', data: normalizeDeviceDoc(d) }) },
    { name: 'telemetry', fn: (id, d) => normalizeTelemetryDoc(id, d, options.retentionDays) },
    { name: 'drying_sessions', fn: (id, d) => normalizeSessionDoc(id, d) },
    { name: 'events', fn: (id, d) => normalizeEventDoc(id, d) },
  ];

  for (const item of plan) {
    const snap = await db.collection(item.name).get();
    let kept = 0;
    let deleted = 0;
    let fieldsBefore = 0;
    let fieldsAfter = 0;
    const deletedIds = [];

    snap.forEach((doc) => {
      const oldData = doc.data();
      fieldsBefore += countDeepFields(oldData);
      const res = item.fn(doc.id, oldData);
      if (res.action === 'DELETE') {
        deleted++;
        deletedIds.push(doc.id);
        ops.push({ type: 'delete', ref: doc.ref });
      } else {
        kept++;
        fieldsAfter += countDeepFields(res.data);
        ops.push({ type: 'set', ref: doc.ref, data: res.data });
      }
    });

    summary.push({
      collection: item.name,
      docs_before: snap.size,
      docs_deleted: deleted,
      docs_after: kept,
      fields_before: fieldsBefore,
      fields_after: fieldsAfter,
      fields_saved: fieldsBefore - fieldsAfter,
      deleted_ids: deletedIds,
    });
  }

  console.table(
    summary.map(({ deleted_ids, ...row }) => row)
  );
  for (const row of summary) {
    if (row.deleted_ids.length > 0) {
      console.log(`• [${row.collection}] Sẽ xóa ${row.deleted_ids.length} doc rác/test:`, row.deleted_ids.join(', '));
    }
  }

  if (options.apply) {
    console.log(`\n⏳ Đang thực thi ${ops.length} thao tác (batch commit)...`);
    await commitBatches(db, ops);
    console.log('✅ Đã dọn dẹp & chuẩn hóa toàn bộ Cloud Firestore thành công!\n');
  } else {
    console.log(`\nℹ️  Chế độ DRY-RUN: chưa ghi gì lên Cloud. Chạy lại với '--apply' để áp dụng (${ops.length} thao tác).\n`);
  }

  return summary;
}

if (require.main === module) {
  runCleanup().then(() => process.exit(0)).catch((err) => {
    console.error('❌ Lỗi cleanup Firestore:', err);
    process.exit(1);
  });
}

module.exports = {
  normalizeUserDoc,
  normalizeDeviceDoc,
  normalizeTelemetryDoc,
  normalizeSessionDoc,
  normalizeEventDoc,
  runCleanup,
};
