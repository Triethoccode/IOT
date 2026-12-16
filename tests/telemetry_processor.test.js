'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { processTelemetry } = require('../backend/tab1_uplink');

test('processTelemetry: ignores simulation and missing device_id', () => {
  assert.equal(processTelemetry({ payload: { is_simulation: true, device_id: 'esp32_01' } }), null);
  assert.equal(processTelemetry({ payload: { temp: 28 } }), null);
  assert.equal(processTelemetry({ payload: 'invalid json {' }), null);
});

test('processTelemetry: formats 13 outputs correctly for normal telemetry', () => {
  const flowStore = new Map();
  const flow = {
    get: (key) => flowStore.get(key),
    set: (key, val) => flowStore.set(key, val)
  };
  const globalStore = new Map();
  const global = {
    get: (key) => globalStore.get(key)
  };

  const now = 1700000000000;
  const msg = {
    payload: JSON.stringify({
      device_id: 'esp32_01',
      temp: 29.5,
      hum: 65,
      rain_pct: 0,
      weather_type: 'NANG_RAO',
      rack_state: 1,
      fan: false,
      light: false,
      drying_sec: 1800,
      drying_min: 30,
      drying_time_str: '00:30:00',
      rssi: -60,
      ip: '192.168.1.50'
    })
  };

  const outputs = processTelemetry(msg, flow, global, null, now);
  assert.ok(Array.isArray(outputs));
  assert.equal(outputs.length, 13);

  // Output 0: rssi
  assert.equal(outputs[0].payload, -60);
  // Output 1: ip
  assert.equal(outputs[1].payload, '192.168.1.50');
  // Output 2: null (online status is checked via heartbeat)
  assert.equal(outputs[2], null);
  // Output 3: temp
  assert.equal(outputs[3].payload, 29.5);
  // Output 4: hum
  assert.equal(outputs[4].payload, 65);
  // Output 5: rain_percent
  assert.equal(outputs[5].payload, 0);
  // Output 6: weather label
  assert.match(outputs[6].payload, /NẮNG RÁO/);
  // Output 7: rack status text
  assert.match(outputs[7].payload, /ĐANG PHƠI NGOÀI TRỜI/);
  // Output 11: dryer advice
  assert.match(outputs[11].payload, /Quần áo đang phơi nắng tự nhiên/);
  // Output 12: formattedPayload
  assert.equal(outputs[12].payload.device_id, 'esp32_01');
  assert.equal(outputs[12].payload.drying_minutes, 30);
});

test('processTelemetry: 60s Firestore sample filter', () => {
  const flowStore = new Map();
  const flow = {
    get: (key) => flowStore.get(key),
    set: (key, val) => flowStore.set(key, val)
  };
  const global = { get: () => null };

  const msg = {
    payload: {
      device_id: 'esp32_01',
      temp: 30,
      hum: 60,
      rain_pct: 0,
      rack_state: 1
    }
  };

  // Sample 1 at t = 0 -> saved
  const out1 = processTelemetry(msg, flow, global, null, 1000000);
  assert.equal(out1[12].payload.firestore_saved_60s, true);

  // Sample 2 at t = 10s -> not saved (filtered)
  const out2 = processTelemetry(msg, flow, global, null, 1010000);
  assert.equal(out2[12].payload.firestore_saved_60s, false);

  // Sample 3 at t = 65s -> saved
  const out3 = processTelemetry(msg, flow, global, null, 1065000);
  assert.equal(out3[12].payload.firestore_saved_60s, true);
});

test('processTelemetry: keeps 2.5s realtime light_percent, does not persist shadow, and does not duplicate drying_sessions on retract', () => {
  const flowStore = new Map();
  const flow = {
    get: (key) => flowStore.get(key),
    set: (key, val) => flowStore.set(key, val)
  };
  const shadowCalls = [];
  const sessionCalls = [];
  const global = {
    get: (key) => {
      if (key === 'aeroDryControl') {
        return { updateShadow: (id, patch, now, opts) => shadowCalls.push({ id, patch, now, opts }) };
      }
      if (key === 'aeroDryBackend') {
        return {
          firestoreService: {
            handleTelemetry: () => {},
            handleSessionPacket: (p) => sessionCalls.push(p)
          }
        };
      }
      return null;
    }
  };

  // t=0: extended (rack_state = 1) with light_percent
  const out1 = processTelemetry({
    payload: {
      device_id: 'esp32_01',
      temp: 31,
      hum: 60,
      rain_pct: 0,
      rack_state: 1,
      sensors: { light_percent: 84, is_dark: false }
    }
  }, flow, global, null, 2000000);

  assert.equal(out1[12].payload.light_percent, 84);
  assert.equal(out1[12].payload.is_dark, false);
  assert.equal(shadowCalls[0].opts.persist, false);

  // t=2.5s: retracted (rack_state 1 -> 0) -> must still emit 2.5s realtime UI payload, but NOT duplicate handleSessionPacket
  const out2 = processTelemetry({
    payload: {
      device_id: 'esp32_01',
      temp: 29,
      hum: 80,
      rain_pct: 45,
      rack_state: 0,
      sensors: { light_percent: 32, is_dark: false }
    }
  }, flow, global, null, 2002500);

  assert.equal(out2[12].payload.light_percent, 32);
  assert.equal(out2[12].payload.rain_percent, 45);
  assert.equal(sessionCalls.length, 0, 'processTelemetry must not duplicate drying_sessions (handled by processSession)');
});
