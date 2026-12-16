'use strict';

// Four Node-RED outputs: command MQTT, per-client feedback, connection, simulation.
function routeMessage(gateway, msg, now = Date.now()) {
  const feedback = gateway.tick(now);
  let mqtt = null, simulation = null;
  const socketid = msg.socketid;
  if (msg.topic === 'login_action') {
    feedback.push(gateway.login(msg, now));
  } else if (msg.topic === 'simulation_mode' || msg.topic === 'sim') {
    const session = gateway.sessions.get(socketid);
    if (!session) feedback.push(gateway.result('REJECTED', 'UNAUTHENTICATED', socketid));
    else {
      session.simulation = msg.payload === true;
      feedback.push({ socketid, payload: { kind: 'simulation', enabled: session.simulation, device_id: session.deviceId || gateway.deviceId } });
    }
  } else if (msg.topic === '$broker') {
    gateway.brokerOnline = msg.status?.text === 'node-red:common.status.connected' || msg.status?.text === 'connected';
    if (!gateway.brokerOnline) gateway.device.online = false;
    feedback.push(...gateway.tick(now));
  } else if (msg.topic === `aerodry/g21/${gateway.deviceId}/heartbeat`) {
    gateway.heartbeat(msg, now);
    feedback.push(...gateway.tick(now));
  } else if (msg.topic === `aerodry/g21/${gateway.deviceId}/ack`) {
    const result = gateway.ack(msg, now);
    if (result) feedback.push(result);
  } else if (msg.topic === `aerodry/g21/sim/${gateway.deviceId}/telemetry` || (msg.topic?.startsWith('aerodry/g21/sim/') && msg.topic?.endsWith('/telemetry'))) {
    const session = gateway.sessions.get(socketid);
    if (!session?.simulation) feedback.push(gateway.result('REJECTED', 'SIMULATION_DISABLED', socketid));
    else if (msg.payload && typeof msg.payload === 'object') {
      const p = msg.payload;
      const devId = p.device_id || session.deviceId || gateway.deviceId;
      // Simulation chỉ cập nhật RAM Shadow cục bộ (persist: false), tuyệt đối không ghi đè devices trên Cloud Firestore
      gateway.updateShadow(devId, p, now, { persist: false });
      // UI preview only: never feeds real telemetry/history/notifications.
      simulation = { socketid, payload: { is_simulation: true, device_id: devId, temperature: Number(p.temp), humidity: Number(p.hum),
        rain_percent: Number(p.rain_pct), weather_type: p.weather_type, rack_state: p.rack_state,
        drying_seconds: Number(p.drying_sec || 0), fan_active: !!p.fan, light_active: !!p.light,
        control_mode: p.mode || 'AUTO', wifi_rssi: null, device_ip: 'Simulation' } };
    }
  } else if (msg.topic === 'simulation_command') {
    const session = gateway.sessions.get(socketid);
    const p = msg.payload || {};
    const devId = p.device_id || session?.deviceId || gateway.deviceId;
    let patch = {};
    if (p.action === 'SET_FAN') {
      patch.fan_state = p.params?.state;
      patch.fan_active = p.params?.state === 'ON';
    } else if (p.action === 'SET_ROD') {
      patch.rod_state = p.params?.target;
      patch.rack_state = p.params?.target === 'EXTENDED' ? 1 : 0;
    } else if (p.action === 'SET_LIGHT') {
      patch.light_state = p.params?.state;
      patch.light_mode = p.params?.mode;
    } else if (p.action === 'SET_MODE') {
      patch.control_mode = p.params?.mode;
    } else if (p.action === 'RESET_COUNTER') {
      patch.drying_seconds = 0;
    } else {
      patch = p;
    }
    // Lệnh mô phỏng chỉ cập nhật RAM Shadow cục bộ (persist: false), không ghi lên Cloud Firestore
    const shadow = gateway.updateShadow(devId, patch, now, { persist: false });
    feedback.push(gateway.result('ACCEPTED', 'OK', socketid, {
      device_id: devId,
      resulting_state: {
        rod_state: shadow.rack_state === 1 ? 'EXTENDED' : 'RETRACTED',
        fan_state: shadow.fan_active ? 'ON' : 'OFF',
        light_state: shadow.light_active ? 'ON' : 'OFF',
        control_mode: shadow.control_mode,
        light_mode: shadow.light_mode,
        total_drying_sec: shadow.drying_seconds,
        demo_fast_dry: shadow.demo_fast_dry
      }
    }));
  } else if (msg.topic !== '$tick') {
    const result = gateway.command(msg, now);
    mqtt = result.mqtt || null;
    feedback.push(result.feedback);
  }
  return [mqtt, feedback.length ? feedback : null, { payload: gateway.connection(now) }, simulation];
}

module.exports = { routeMessage };
