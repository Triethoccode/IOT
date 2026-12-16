'use strict';
process.env.NODE_ENV = 'test';
const { test, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAeroDryBackend } = require('../backend/services/index');
const aeroDryTab1 = require('../backend/tab1_uplink');
const aeroDryTab3 = require('../backend/tab3_alerts');
const aeroDryTab4 = require('../backend/tab4_api');

describe('W18, W19, W21 - Cloud Flow Node-RED & Backend Verification', () => {
  const flows = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../nodered_data/flows.json'), 'utf8'));

  it('Flow contains MQTT In node for aerodry/g21/esp32_01/session wired to fn_process_session', () => {
    const sessionMqtt = flows.find(n => n.id === 'mqtt_in_session');
    assert.ok(sessionMqtt, 'mqtt_in_session must exist in flows.json');
    assert.equal(sessionMqtt.topic, 'aerodry/g21/esp32_01/session');
    assert.deepEqual(sessionMqtt.wires, [['fn_process_session']]);

    const sessionFn = flows.find(n => n.id === 'fn_process_session');
    assert.ok(sessionFn, 'fn_process_session must exist');
    assert.ok(
      sessionFn.func.includes('handleSessionPacket') || sessionFn.func.includes('aeroDryTab1'),
      'fn_process_session must delegate to aeroDryTab1.processSession'
    );
  });

  it('fn_process_session saves session packet to Firestore drying_sessions and batches', async () => {
    const backend = createAeroDryBackend();
    const sessionFn = flows.find(n => n.id === 'fn_process_session');

    // Context mock
    const flowContext = new Map();
    const mockFlow = {
      get: (k) => flowContext.get(k),
      set: (k, v) => flowContext.set(k, v)
    };
    const mockGlobal = {
      get: (k) => ({ aeroDryBackend: backend, aeroDryTab1, aeroDryTab3, aeroDryTab4 }[k] || null)
    };
    const mockNode = { warn: () => {} };

    const runSessionNode = (msg) => {
      const flow = mockFlow;
      const global = mockGlobal;
      const node = mockNode;
      return eval(`(function(msg) { ${sessionFn.func} })(msg)`);
    };

    const sessionPacket = {
      device_id: 'esp32_01',
      group_id: 'G21_24C11',
      batch_id: 'BATCH_TEST_001',
      session_id: 1,
      event_type: 'SESSION_CLOSED',
      start_epoch: 1762930000,
      end_epoch: 1762930600,
      session_duration_sec: 600,
      batch_total_drying_sec: 600,
      formatted_batch_total: '00:10:00',
      reason: 'RAIN',
      reason_vi: 'Thu sào do phát hiện mưa',
      is_simulation: false
    };

    const result = runSessionNode({ payload: sessionPacket });
    assert.ok(result, 'Node must return recorded result');
    assert.equal(result.payload.event, 'SESSION_RECORDED');

    // Wait for async Firestore persistence
    await new Promise(r => setTimeout(r, 600));

    // Verify written to Firestore backend
    const sessions = await backend.historyQueryService._queryDryingSessions('esp32_01', 0, Date.now() + 1000000, 10);
    assert.ok(sessions.length >= 1, 'Firestore drying_sessions must contain the saved session');
    const saved = sessions.find(s => s.batch_id === 'BATCH_TEST_001');
    assert.ok(saved, 'Saved session must match batch_id');
    assert.equal(saved.duration_sec, 600);
    assert.equal(saved.retract_reason, 'RAIN');
  });

  it('fn_emergency_alert saves alert event to Firestore events collection', async () => {
    const backend = createAeroDryBackend({}, {
      transports: {
        pushSender: async () => ({ ok: true }),
        emailSender: async () => ({ ok: true })
      }
    });
    const alertFn = flows.find(n => n.id === 'fn_emergency_alert');

    const flowContext = new Map();
    const mockFlow = {
      get: (k) => flowContext.get(k),
      set: (k, v) => flowContext.set(k, v)
    };
    const mockGlobal = {
      get: (k) => ({ aeroDryBackend: backend, aeroDryTab1, aeroDryTab3, aeroDryTab4 }[k] || null)
    };
    const mockNode = { warn: () => {} };
    const mockEnv = { get: () => 'TEST_KEY' };

    const runAlertNode = (msg) => {
      const flow = mockFlow;
      const global = mockGlobal;
      const node = mockNode;
      const env = mockEnv;
      return eval(`(function(msg) { ${alertFn.func} })(msg)`);
    };

    const alertPacket = {
      event_id: 'EVT_RAIN_TEST_999',
      device_id: 'esp32_01',
      event_code: 'AUTO_RAIN_RETRACT',
      message_vi: 'Phát hiện mưa rào! Đã thu sào an toàn.',
      formatted_time: '00:30:00',
      is_simulation: false
    };

    const outputs = runAlertNode({ payload: alertPacket });
    assert.equal(outputs.length, 3, 'Must have 3 outputs');

    // Verify stored in Firestore events
    const events = await backend.historyQueryService._queryEvents('esp32_01', 0, Date.now() + 1000000, 10);
    const saved = events.find(e => e.event_id === 'EVT_RAIN_TEST_999');
    assert.ok(saved, 'Firestore events must contain the saved event');
    assert.equal(saved.event_code, 'AUTO_RAIN_RETRACT');
  });

  it('fn_emergency_alert with is_simulation: true NEVER dispatches PushSafer/Email and NEVER saves to Firestore', async () => {
    let pushCalls = 0;
    let emailCalls = 0;
    const backend = createAeroDryBackend({}, {
      transports: {
        pushSender: async () => { pushCalls++; return { ok: true }; },
        emailSender: async () => { emailCalls++; return { ok: true }; }
      }
    });
    const alertFn = flows.find(n => n.id === 'fn_emergency_alert');

    const flowContext = new Map();
    const mockFlow = {
      get: (k) => flowContext.get(k),
      set: (k, v) => flowContext.set(k, v)
    };
    const mockGlobal = {
      get: (k) => ({ aeroDryBackend: backend, aeroDryTab1, aeroDryTab3, aeroDryTab4 }[k] || null)
    };
    const mockNode = { warn: () => {} };
    const mockEnv = { get: () => 'TEST_KEY' };

    const runAlertNode = (msg) => {
      const flow = mockFlow;
      const global = mockGlobal;
      const node = mockNode;
      const env = mockEnv;
      return eval(`(function(msg) { ${alertFn.func} })(msg)`);
    };

    const simAlert = {
      event_id: 'EVT_SIM_ONLY_001',
      device_id: 'esp32_01',
      event_code: 'AUTO_RAIN_RETRACT',
      message_vi: 'Mô phỏng mưa',
      is_simulation: true
    };

    const outputs = runAlertNode({ payload: simAlert });
    assert.strictEqual(outputs[0], null, 'Output 0 (PushSafer) must be null for simulation');
    assert.strictEqual(outputs[1], null, 'Output 1 (Email) must be null for simulation');
    assert.ok(outputs[2], 'Output 2 (UI Toast) may show simulation toast');
    assert.ok(outputs[2].topic.includes('MÔ PHỎNG'));

    assert.equal(pushCalls, 0, 'No push calls should be dispatched for simulation');
    assert.equal(emailCalls, 0, 'No email calls should be dispatched for simulation');

    const events = await backend.historyQueryService._queryEvents('esp32_01', 0, Date.now() + 1000000, 10);
    const found = events.find(e => e.event_id === 'EVT_SIM_ONLY_001');
    assert.strictEqual(found, undefined, 'Simulation event must NEVER be saved to Firestore');
  });

  it('fn_emergency_alert deduplicates concurrent messages with the same event_id', async (t) => {
    let pushCalls = 0;
    let emailCalls = 0;
    const backend = createAeroDryBackend({
      deviceId: 'esp32_01',
      pushsafer: { privateKey: 'TEST_PUSHSAFER_KEY', deviceId: 'phone_owner' },
    }, {
      transports: {
        pushSender: async () => { pushCalls++; return { ok: true }; },
        emailSender: async () => { emailCalls++; return { ok: true }; }
      }
    });
    const dispatch = t.mock.method(backend.notificationService, 'processAlertEvent');
    const alertFn = flows.find(n => n.id === 'fn_emergency_alert');

    const flowContext = new Map();
    const mockFlow = {
      get: (k) => flowContext.get(k),
      set: (k, v) => flowContext.set(k, v)
    };
    const mockGlobal = {
      get: (k) => ({ aeroDryBackend: backend, aeroDryTab1, aeroDryTab3, aeroDryTab4 }[k] || null)
    };
    const mockNode = { warn: () => {} };
    const mockEnv = { get: () => 'TEST_KEY' };

    const runAlertNode = (msg) => {
      const flow = mockFlow;
      const global = mockGlobal;
      const node = mockNode;
      const env = mockEnv;
      return eval(`(function(msg) { ${alertFn.func} })(msg)`);
    };

    const alert1 = {
      event_id: 'EVT_CONCURRENT_DUP_100',
      device_id: 'esp32_01',
      event_code: 'AUTO_RAIN_RETRACT',
      message_vi: 'Mưa rào lớn',
      is_simulation: false
    };

    const out1 = runAlertNode({ payload: alert1 });
    const out2 = runAlertNode({ payload: alert1 }); // duplicate event_id

    assert.ok(out1[0], 'First message must be accepted');
    assert.strictEqual(out2[0], null, 'Second message with same event_id must be suppressed');
    assert.strictEqual(out2[1], null, 'Second message email must be suppressed');
    assert.strictEqual(out2[2], null, 'Second message toast must be suppressed');
    assert.equal(dispatch.mock.callCount(), 1, 'Only the first message should reach the notification service');
    await dispatch.mock.calls[0].result;
    assert.equal(pushCalls, 1, 'Only exactly 1 PushSafer call should be dispatched');
    assert.equal(emailCalls, 1, 'Only exactly 1 Email SMTP call should be dispatched');
  });

  it('fn_w19_query_history_24h queries from Firestore and survives Node-RED restart', async () => {
    const backend = createAeroDryBackend();
    // Seed Firestore with a sample and session
    await backend.firestoreService.handleTelemetry({
      device_id: 'esp32_01',
      temp: 28.5,
      hum: 65,
      rain_pct: 0,
      rack_state: 1,
      drying_sec: 1200,
      is_simulation: false
    }, Date.now() - 60000);

    await backend.firestoreService.handleSessionPacket({
      device_id: 'esp32_01',
      batch_id: 'BATCH_RESTART_TEST',
      session_id: 1,
      event_type: 'SESSION_CLOSED',
      session_duration_sec: 1200,
      reason: 'RAIN',
      is_simulation: false
    }, Date.now() - 30000);

    const histFn = flows.find(n => n.id === 'fn_w19_query_history_24h');

    // Simulate Node-RED restarting: flow context is completely EMPTY!
    const emptyFlowContext = new Map();
    const mockFlow = {
      get: (k) => emptyFlowContext.get(k),
      set: (k, v) => emptyFlowContext.set(k, v)
    };
    const mockGlobal = {
      get: (k) => ({ aeroDryBackend: backend, aeroDryTab1, aeroDryTab3, aeroDryTab4 }[k] || null)
    };

    let sentMsg = null;
    const mockNode = {
      send: (m) => { sentMsg = m; },
      done: () => {},
      warn: () => {}
    };

    const reqMsg = {
      req: { query: { device_id: 'esp32_01', hours: '24' } },
      payload: {}
    };

    const runHistNode = () => {
      const flow = mockFlow;
      const global = mockGlobal;
      const node = mockNode;
      const msg = reqMsg;
      eval(`(function(msg) { ${histFn.func} })(msg)`);
    };

    runHistNode();

    // Wait for async completion
    await new Promise(r => setTimeout(r, 100));

    assert.ok(sentMsg, 'Node must send response');
    assert.equal(sentMsg.payload.ok, true);
    assert.equal(sentMsg.payload.source, 'FIRESTORE_DATABASE');
    assert.ok(sentMsg.payload.has_data, 'Must have data even when Node-RED RAM was completely empty');
    assert.ok(sentMsg.payload.chart_24h.points.length >= 1, 'Must include sensor sample points from Firestore');
    assert.ok(sentMsg.payload.session_logs.length >= 1, 'Must include session logs from Firestore');
    assert.ok(sentMsg.payload.drying_summary.active_batch, 'Must derive active_batch from drying_sessions after restart');
  });

  it('FirestoreService keeps light_percent + expire_at in telemetry, omits sensors from devices, throttles Cloud writes to 60s + dirty-check', async () => {
    const writes = [];
    const mockDb = {
      collection: (colName) => ({
        doc: (docId) => ({
          set: async (data, opts) => {
            writes.push({ colName, docId, data, opts });
          }
        })
      })
    };

    const backend = createAeroDryBackend({
      firestore: { sampleSaveIntervalMs: 60000, deviceSyncIntervalMs: 300000, telemetryRetentionDays: 30 }
    }, { db: mockDb });

    const t0 = 1796000000000;
    const basePayload = {
      device_id: 'esp32_01',
      temp: 30.5,
      hum: 62,
      rain_pct: 5,
      sensors: { dht_valid: true, temperature_c: 30.5, humidity_pct: 62, wet_percent: 5, light_percent: 78, is_dark: false },
      rack_state: 1,
      mode: 'AUTO',
      drying_sec: 120,
      wifi: { rssi: -55, ip: '192.168.1.10' },
      is_simulation: false
    };

    // 1. t0: first sample saves 1 telemetry + 1 devices
    const r0 = await backend.firestoreService.handleTelemetry(basePayload, t0);
    assert.equal(r0.savedSample, true);
    assert.equal(r0.syncedDevice, true);
    assert.equal(writes.length, 2);

    const teleWrite = writes.find(w => w.colName === 'telemetry');
    const devWrite = writes.find(w => w.colName === 'devices');
    assert.equal(teleWrite.data.light_percent, 78, 'telemetry must keep light_percent');
    assert.ok(teleWrite.data.expire_at instanceof Date, 'telemetry must include expire_at TTL Date');
    assert.equal(teleWrite.data.control_mode, undefined, 'telemetry must omit redundant control_mode');
    assert.equal(teleWrite.data.total_drying_sec, undefined, 'telemetry must omit redundant total_drying_sec');
    assert.equal(devWrite.data.sensors, undefined, 'devices must NOT duplicate sensors');

    // 2. t0 + 2.5s..57.5s: 2.5s ticks MUST NOT write anything to Cloud Firestore
    for (let i = 1; i <= 5; i++) {
      const rMid = await backend.firestoreService.handleTelemetry(basePayload, t0 + i * 2500);
      assert.equal(rMid.savedSample, false);
      assert.equal(rMid.reason, 'THROTTLED_60S_INTERVAL');
    }
    assert.equal(writes.length, 2, 'No Cloud writes allowed during 2.5s ticks');

    // 3. t0 + 60s with UNCHANGED actuator/drying state: saves 1 telemetry, skips redundant devices Cloud write
    const r1 = await backend.firestoreService.handleTelemetry(basePayload, t0 + 60000);
    assert.equal(r1.savedSample, true);
    assert.equal(r1.syncedDevice, false, 'Unchanged device state skips Cloud write until heartbeat');
    assert.equal(writes.length, 3);

    // 4. t0 + 120s with CHANGED actuator state: saves 1 telemetry + 1 devices
    const r2 = await backend.firestoreService.handleTelemetry({ ...basePayload, rack_state: 0 }, t0 + 120000);
    assert.equal(r2.savedSample, true);
    assert.equal(r2.syncedDevice, true, 'Changed actuator state must sync devices to Cloud');
    assert.equal(writes.length, 5);

    // 5. HistoryQueryService exposes light_percent and never queries Cloud batches
    const hist = await backend.getHistory24h({ deviceId: 'esp32_01', nowMs: t0 + 130000 });
    assert.equal(hist.chart_24h.points[0].light_percent, 78);

    // 6. cleanupExpiredTelemetry removes samples older than 30 days
    backend.firestoreService.memoryStore.sensor_samples.push({
      sample_id: 'SMP_OLD',
      device_id: 'esp32_01',
      timestamp_ms: t0 - 35 * 86400 * 1000
    });
    const cleanRes = await backend.firestoreService.cleanupExpiredTelemetry(t0 + 130000);
    assert.equal(cleanRes.deletedMemory, 1);

    // 7. setUserProfile writes minimal schema without device_id, pushsafer_device_id, or password_hash
    await backend.firestoreService.setUserProfile('u_test', {
      email: 'Test@Example.com',
      full_name: 'Tester',
      role: 'customer',
      device_id: 'esp32_01',
      assigned_devices: ['esp32_01'],
      pushsafer_device_id: 'gs9999',
      password_hash: 'should_not_be_saved'
    });
    const userWrite = writes.find(w => w.colName === 'users' && w.docId === 'u_test');
    assert.deepEqual(userWrite.data.assigned_devices, ['esp32_01']);
    assert.equal(userWrite.data.device_id, undefined);
    assert.equal(userWrite.data.pushsafer_device_id, undefined);
    assert.equal(userWrite.data.password_hash, undefined);
  });

  it('ControlGateway.updateShadow never persists on 2.5s telemetry or Simulation Mode; only persists on real ACK', () => {
    const { ControlGateway, routeMessage } = require('../backend/tab2_control');
    const persisted = [];
    const fakeFs = {
      saveDeviceActuators: async (devId, act, dry) => {
        persisted.push({ devId, act, dry });
      }
    };
    const gw = new ControlGateway({
      verifyIdentity: (e, p) => e === 'a' && p === 'b',
      firestoreService: fakeFs
    });
    const now = 1800000000000;
    gw.brokerOnline = true;
    gw.login({ socketid: 's1', payload: { email: 'a', password: 'b' } }, now);
    gw.heartbeat({ payload: { device_id: 'esp32_01', group_id: 'G21_24C11', boot_id: 'b1', connection_id: 1, status: 'ONLINE' } }, now);

    // 1. Default updateShadow (like 2.5s telemetry) updates RAM including light_percent/is_dark without writing Firestore
    const sh = gw.updateShadow('esp32_01', { sensors: { light_percent: 66, is_dark: false }, rack_state: 1 }, now);
    assert.equal(sh.light_percent, 66);
    assert.equal(sh.is_dark, false);
    assert.equal(persisted.length, 0);

    // 2. Simulation mode commands & telemetry NEVER persist to Firestore
    routeMessage(gw, { topic: 'simulation_mode', socketid: 's1', payload: true }, now);
    routeMessage(gw, { topic: 'aerodry/g21/sim/esp32_01/telemetry', socketid: 's1', payload: { temp: 35, hum: 40, rain_pct: 0 } }, now);
    routeMessage(gw, { topic: 'simulation_command', socketid: 's1', payload: { action: 'SET_FAN', params: { state: 'ON' } } }, now);
    assert.equal(persisted.length, 0, 'Simulation mode must never persist to Firestore');

    // 3. Real hardware ACK DOES persist to Firestore
    const cmdOut = gw.command({ socketid: 's1', payload: { action: 'SET_ROD', params: { target: 'RETRACTED' } } }, now + 1);
    const cmdId = JSON.parse(cmdOut.mqtt.payload).cmd_id;
    gw.ack({ payload: { device_id: 'esp32_01', boot_id: 'b1', connection_id: 1, cmd_id: cmdId, status: 'ACCEPTED', reason: 'OK', resulting_state: { rod_state: 'RETRACTED' } } }, now + 2);
    assert.equal(persisted.length, 1, 'Real ACK must persist device actuators to Firestore');
    assert.equal(persisted[0].act.rod_state, 'RETRACTED');
  });
});
