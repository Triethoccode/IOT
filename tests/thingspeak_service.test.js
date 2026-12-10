'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ThingSpeakService } = require('../nodered_data/lib/services/thingspeakService');
const { processTelemetry } = require('../nodered_data/lib/fn1_telemetry');

describe('ThingSpeak 5-Field Integration & Node-RED Flow Verification', () => {
  it('maps ESP32 telemetry accurately to 5 ThingSpeak fields and respects DHT11 errors', () => {
    const svc = new ThingSpeakService({
      channelId: '3610219',
      writeApiKey: 'TEST_WRITE_KEY',
      readApiKey: 'TEST_READ_KEY',
    });

    const normal = svc.extractFields({
      device_id: 'esp32_01',
      dht_valid: true,
      temp: 31.4,
      hum: 64,
      rain_pct: 5,
      sensors: { light_percent: 88, wet_percent: 5, temperature_c: 31.4, humidity_pct: 64, dht_valid: true },
      drying_sec: 1500,
      drying_min: 25,
      weather_type: 'NANG_RAO',
      mode: 'AUTO',
      rack_state: 1,
    });

    assert.equal(normal.field1, 31.4);
    assert.equal(normal.field2, 64);
    assert.equal(normal.field3, 5);
    assert.equal(normal.field4, 88);
    assert.equal(normal.field5, 25);
    assert.equal(normal.status, 'NANG_RAO | AUTO | EXTENDED');

    const badDht = svc.extractFields({
      device_id: 'esp32_01',
      dht_valid: false,
      temp: 99,
      hum: 99,
      rain_pct: 40,
      sensors: { dht_valid: false, light_percent: 20, wet_percent: 40 },
      drying_sec: 300,
      rack_state: 0,
    });
    assert.equal(badDht.field1, null);
    assert.equal(badDht.field2, null);
    assert.equal(badDht.field3, 40);
    assert.equal(badDht.field4, 20);
    assert.equal(badDht.field5, 5);
  });

  it('enforces >= 15s rate limit throttle and ignores simulation packets by default', async () => {
    const calls = [];
    const mockFetch = async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: true,
        status: 200,
        json: async () => ({ entry_id: calls.length, created_at: '2026-12-05T04:00:00Z' }),
      };
    };

    const svc = new ThingSpeakService(
      {
        channelId: '3610219',
        writeApiKey: 'TEST_WRITE_KEY',
        pushIntervalMs: 16000,
        allowSimulation: false,
      },
      { fetchFn: mockFetch }
    );

    const simRes = await svc.pushTelemetry({ device_id: 'esp32_01', is_simulation: true, temp: 30 }, 1000000);
    assert.equal(simRes.pushed, false);
    assert.equal(simRes.reason, 'SIMULATION_IGNORED');
    assert.equal(calls.length, 0);

    const first = await svc.pushTelemetry({ device_id: 'esp32_01', temp: 30.5, hum: 62, rain_pct: 0, drying_min: 10 }, 1000000);
    assert.equal(first.pushed, true);
    assert.equal(first.entry_id, 1);
    assert.equal(calls.length, 1);

    const throttled = await svc.pushTelemetry({ device_id: 'esp32_01', temp: 30.6, hum: 61, rain_pct: 0, drying_min: 10 }, 1010000);
    assert.equal(throttled.pushed, false);
    assert.equal(throttled.reason, 'THROTTLED_RATE_LIMIT');
    assert.equal(calls.length, 1);

    const second = await svc.pushTelemetry({ device_id: 'esp32_01', temp: 31.0, hum: 60, rain_pct: 0, drying_min: 11 }, 1016000);
    assert.equal(second.pushed, true);
    assert.equal(second.entry_id, 2);
    assert.equal(calls.length, 2);
  });

  it('normalizes ThingSpeak feeds JSON and builds 5 iframe chart URLs', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        channel: {
          id: 3610219,
          name: 'IOT',
          field1: 'Nhiet do (C)',
          field2: 'Do am',
          field3: 'Muc mua',
          field4: 'Anh sang',
          field5: 'Thoi gian phoi',
          last_entry_id: 2,
        },
        feeds: [
          { entry_id: 1, created_at: '2026-12-05T04:00:00Z', field1: '30.5', field2: '65', field3: '0', field4: '80', field5: '12', status: 'NANG_RAO | AUTO | EXTENDED' },
          { entry_id: 2, created_at: '2026-12-05T04:00:20Z', field1: null, field2: '', field3: '45', field4: '25', field5: '12', status: 'MUA_BONG_MAY | AUTO | RETRACTED' },
        ],
      }),
    });

    const svc = new ThingSpeakService(
      { channelId: '3610219', readApiKey: 'TEST_READ_KEY' },
      { fetchFn: mockFetch }
    );

    const data = await svc.fetchFeeds({ results: 60 });
    assert.equal(data.ok, true);
    assert.equal(data.channel.id, 3610219);
    assert.equal(data.channel.fields.length, 5);
    assert.equal(data.feed_count, 2);
    assert.equal(data.feeds[0].field1, 30.5);
    assert.equal(data.feeds[1].field1, null);
    assert.equal(data.feeds[1].field2, null);
    assert.equal(data.feeds[1].field3, 45);
    assert.equal(data.chart_urls.length, 5);
    assert.match(data.chart_urls[0].iframe_url, /channels\/3610219\/charts\/1/);
  });

  it('processTelemetry forwards real ESP32 telemetry to backend.thingspeakService.pushTelemetry', () => {
    let pushedPayload = null;
    const flowStore = new Map();
    const flow = { get: (k) => flowStore.get(k), set: (k, v) => flowStore.set(k, v) };
    const global = {
      get: (k) => (k === 'aeroDryBackend' ? {
        thingspeakService: {
          pushTelemetry: async (payload) => { pushedPayload = payload; return { pushed: true }; },
        },
      } : null),
    };

    const out = processTelemetry({
      payload: { device_id: 'esp32_01', temp: 29.8, hum: 63, rain_pct: 0, rack_state: 1, drying_min: 15 },
    }, flow, global, null, 1700000000000);

    assert.equal(out.length, 13);
    assert.ok(pushedPayload, 'Expected processTelemetry to invoke thingspeakService.pushTelemetry');
    assert.equal(pushedPayload.temp, 29.8);
  });

  it('flows.json exposes /api/thingspeak/feeds and renders Firestore + ThingSpeak chart views', () => {
    const flows = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../nodered_data/flows.json'), 'utf8'));
    const httpIn = flows.find(n => n.id === 'http_in_thingspeak_feeds');
    const fnNode = flows.find(n => n.id === 'fn_thingspeak_feeds');
    const httpOut = flows.find(n => n.id === 'http_out_thingspeak_feeds');
    const uiNode = flows.find(n => n.id === 'ui_stitch_webapp');

    assert.ok(httpIn && httpIn.url === '/api/thingspeak/feeds' && httpIn.method === 'get');
    assert.ok(fnNode && fnNode.func.includes('getThingSpeakFeeds'));
    assert.ok(httpOut && httpOut.type === 'http response');
    assert.ok(uiNode && uiNode.format.includes('chart.umd.min.js'));
    // Verify HTML portion (excluding trailing <script>) preserves ALL original dashboard controls AND new chart views
    const htmlOnly = uiNode.format.replace(/<script>[\s\S]*?<\/script>\s*$/, '');
    for (const marker of ['id="ad-sw-fan"', 'id="ad-sw-light"', 'id="ad-sw-auto"', 'id="ad-sw-sim"', 'id="ad-temp-val"', 'id="ad-hum-val"', 'id="ad-rain-bar"', 'id="ad-timer-clock"', 'id="ad-sim-panel"', 'id="ad-chart-db-temphum"', 'id="view-thingspeak"', 'id="ad-ts-chart-temphum"', 'id="ad-ts-chart-rain"', 'id="ad-ts-chart-light"', 'id="ad-ts-table-body"']) {
      assert.ok(htmlOnly.includes(marker), `HTML must include ${marker}`);
    }
    for (const removed of ['id="ad-ts-chart-drying"', 'id="ad-ts-chart-rainlight"', 'id="ad-ts-f1-val"']) {
      assert.ok(!htmlOnly.includes(removed), `HTML must not include removed element ${removed}`);
    }
  });
});
