'use strict';

const crypto = require('node:crypto');

// W17: single owner of pending commands and device liveness. No command retries.
class ControlGateway {
  constructor({ deviceId = 'esp32_01', groupId = 'G21_24C11', offlineMs = 25000,
    ackMs = 5000, sessionMs = 3600000, email = '', passwordHash = '',
    verifyIdentity, firestoreService, id = () => `CMD_${crypto.randomUUID()}` } = {}) {
    Object.assign(this, { deviceId, groupId, offlineMs, ackMs, sessionMs, email, passwordHash, verifyIdentity, firestoreService, id });
    this.verifyIdentity = verifyIdentity || ((user, password) => {
      // Local adapter for integration. Triet can replace with verified Firebase identity.
      if (!user || typeof user !== 'string' || !password || typeof password !== 'string') {
        return { ok: false, reason: 'MISSING_FIELDS', message: 'Vui lòng nhập đầy đủ email và mật khẩu.' };
      }
      const trimmedUser = user.trim().toLowerCase();
      const trimmedEmail = (email || '').trim().toLowerCase();
      if (!email || trimmedUser !== trimmedEmail) {
        return { ok: false, reason: 'EMAIL_NOT_FOUND', message: 'Tài khoản (email) không tồn tại trên hệ thống.' };
      }
      if (!passwordHash || password.length > 256) {
        return { ok: false, reason: 'WRONG_PASSWORD', message: 'Mật khẩu không chính xác. Vui lòng kiểm tra lại.' };
      }
      const [salt, expected] = passwordHash.split(':');
      if (!/^[a-f0-9]{32}$/.test(salt || '') || !/^[a-f0-9]{128}$/.test(expected || '')) {
        return { ok: false, reason: 'WRONG_PASSWORD', message: 'Mật khẩu không chính xác. Vui lòng kiểm tra lại.' };
      }
      const check = crypto.timingSafeEqual(crypto.scryptSync(password, salt, 64), Buffer.from(expected, 'hex'));
      return check ? { ok: true, reason: 'OK', message: 'Đăng nhập thành công.' } : { ok: false, reason: 'WRONG_PASSWORD', message: 'Mật khẩu không chính xác. Vui lòng kiểm tra lại.' };
    });
    this.reset();
  }

  reset() {
    this.sessions = new Map();
    this.loginAttempts = new Map();
    this.pending = null;
    this.device = { online: false, lastSeen: 0, bootId: null, connectionId: null, rssi: null, ip: null };
    this.devices = new Map();
    this.shadows = new Map();
    this.brokerOnline = false;
  }

  getShadow(deviceId, now = Date.now()) {
    const devId = deviceId || this.deviceId;
    let s = this.shadows.get(devId);
    if (!s) {
      s = {
        device_id: devId,
        rack_state: 0,
        fan_active: false,
        light_active: false,
        control_mode: 'AUTO',
        light_mode: 'AUTO',
        drying_seconds: 0,
        demo_fast_dry: false,
        temperature: null,
        humidity: null,
        rain_percent: null,
        light_percent: null,
        is_dark: null,
        weather_type: 'NANG_RAO',
        fan_timer_sec: 0,
        fan_started_at_ms: null,
        last_updated_ms: now
      };
      if (this.firestoreService) {
        let doc = null;
        if (this.firestoreService.memoryStore?.devices) {
          doc = this.firestoreService.memoryStore.devices.get(devId);
        }
        if (doc && doc.actuators) {
          if (doc.actuators.fan_state !== undefined) s.fan_active = doc.actuators.fan_state === 'ON';
          if (doc.actuators.rod_state !== undefined) s.rack_state = doc.actuators.rod_state === 'EXTENDED' ? 1 : 0;
          if (doc.actuators.light_state !== undefined) s.light_active = doc.actuators.light_state === 'ON';
          if (doc.actuators.control_mode) s.control_mode = doc.actuators.control_mode;
          if (doc.actuators.light_mode) s.light_mode = doc.actuators.light_mode;
        }
        if (doc && doc.drying && (doc.drying.total_drying_sec || doc.drying.drying_seconds)) {
          s.drying_seconds = Number(doc.drying.total_drying_sec || doc.drying.drying_seconds);
        }
      }
      this.shadows.set(devId, s);
      return { ...s };
    }

    // Đếm ngầm thời gian phơi/sấy và đếm ngược quạt khi client vắng mặt
    const elapsedSec = Math.max(0, Math.floor((now - (s.last_updated_ms || now)) / 1000));
    if (elapsedSec > 0) {
      if (s.rack_state === 1) {
        s.drying_seconds = (s.drying_seconds || 0) + elapsedSec;
      }
      if (s.fan_active && s.fan_timer_sec > 0 && s.fan_started_at_ms) {
        const fanElapsed = Math.floor((now - s.fan_started_at_ms) / 1000);
        const remain = s.fan_timer_sec - fanElapsed;
        if (remain <= 0) {
          s.fan_active = false;
          s.fan_timer_sec = 0;
          s.fan_started_at_ms = null;
        } else {
          s.fan_remaining_sec = remain;
        }
      }
      s.last_updated_ms = now;
    }
    return { ...s };
  }

  updateShadow(deviceId, patch = {}, now = Date.now(), options = {}) {
    const devId = deviceId || this.deviceId;
    const s = this.getShadow(devId, now);
    const shouldPersist = Boolean(options && options.persist === true);
    if (patch.rack_state !== undefined) {
      s.rack_state = patch.rack_state === 'EXTENDED' || patch.rack_state === 1 ? 1 : 0;
      if (s.rack_state === 1 && s.fan_active) {
        s.fan_active = false;
        s.fan_timer_sec = 0;
        s.fan_started_at_ms = null;
      }
    }
    if (patch.rod_state !== undefined) {
      s.rack_state = patch.rod_state === 'EXTENDED' ? 1 : 0;
      if (s.rack_state === 1 && s.fan_active) {
        s.fan_active = false;
        s.fan_timer_sec = 0;
        s.fan_started_at_ms = null;
      }
    }
    if (patch.fan_active !== undefined) {
      s.fan_active = Boolean(patch.fan_active);
      if (s.fan_active) {
        s.fan_started_at_ms = s.fan_started_at_ms || now;
        if (patch.fan_timer_sec) s.fan_timer_sec = patch.fan_timer_sec;
      } else {
        s.fan_timer_sec = 0;
        s.fan_started_at_ms = null;
      }
    }
    if (patch.fan_state !== undefined) {
      s.fan_active = patch.fan_state === 'ON';
      if (s.fan_active) {
        s.fan_started_at_ms = s.fan_started_at_ms || now;
        if (patch.fan_timer_sec) s.fan_timer_sec = patch.fan_timer_sec;
      } else {
        s.fan_timer_sec = 0;
        s.fan_started_at_ms = null;
      }
    }
    if (patch.light_active !== undefined) s.light_active = Boolean(patch.light_active);
    if (patch.light_state !== undefined) s.light_active = patch.light_state === 'ON';
    if (patch.control_mode !== undefined) s.control_mode = patch.control_mode;
    if (patch.mode !== undefined) s.control_mode = patch.mode;
    if (patch.light_mode !== undefined) s.light_mode = patch.light_mode;
    if (patch.drying_seconds !== undefined) s.drying_seconds = Number(patch.drying_seconds);
    if (patch.total_drying_sec !== undefined) s.drying_seconds = Number(patch.total_drying_sec);
    if (patch.drying_sec !== undefined) s.drying_seconds = Number(patch.drying_sec);
    if (patch.demo_fast_dry !== undefined) s.demo_fast_dry = Boolean(patch.demo_fast_dry);
    if (patch.temperature !== undefined) s.temperature = patch.temperature;
    if (patch.temp !== undefined) s.temperature = patch.temp;
    if (patch.humidity !== undefined) s.humidity = patch.humidity;
    if (patch.hum !== undefined) s.humidity = patch.hum;
    if (patch.rain_percent !== undefined) s.rain_percent = patch.rain_percent;
    if (patch.rain_pct !== undefined) s.rain_percent = patch.rain_pct;
    if (patch.light_percent !== undefined) s.light_percent = patch.light_percent;
    if (patch.sensors?.light_percent !== undefined) s.light_percent = patch.sensors.light_percent;
    if (patch.is_dark !== undefined) s.is_dark = Boolean(patch.is_dark);
    if (patch.sensors?.is_dark !== undefined) s.is_dark = Boolean(patch.sensors.is_dark);
    if (patch.weather_type !== undefined) s.weather_type = patch.weather_type;
    s.last_updated_ms = now;
    this.shadows.set(devId, s);
    // Chỉ ghi lên Cloud Firestore khi có cờ persist: true (ví dụ ACK lệnh điều khiển thật),
    // tránh ghi spam mỗi 2.5s telemetry hoặc rò rỉ trạng thái từ Simulation Mode
    if (shouldPersist && this.firestoreService && typeof this.firestoreService.saveDeviceActuators === 'function') {
      this.firestoreService.saveDeviceActuators(devId, {
        fan_state: s.fan_active ? 'ON' : 'OFF',
        rod_state: s.rack_state === 1 ? 'EXTENDED' : 'RETRACTED',
        light_state: s.light_active ? 'ON' : 'OFF',
        control_mode: s.control_mode,
        light_mode: s.light_mode
      }, {
        total_drying_sec: s.drying_seconds
      }, now).catch?.(() => {});
    }
    return { ...s };
  }

  connection(now) {
    return { kind: 'connection', device_id: this.deviceId,
      online: this.brokerOnline && this.device.online && now - this.device.lastSeen < this.offlineMs,
      last_seen_ms: this.device.lastSeen || null, rssi: this.device.rssi, ip: this.device.ip };
  }

  result(status, reason, socketid, extra = {}) {
    return { socketid, payload: { kind: 'command_result', status, reason, ...extra } };
  }

  tick(now) {
    const messages = [];
    for (const [socket, session] of this.sessions) if (now >= session.expires) this.sessions.delete(socket);
    for (const [socket, attempt] of this.loginAttempts) if (now - attempt.started >= 60000) this.loginAttempts.delete(socket);
    if (!this.connection(now).online) this.device.online = false;
    if (this.pending && (now >= this.pending.deadline || !this.connection(now).online)) {
      const p = this.pending;
      this.pending = null;
      messages.push(this.result('TIMEOUT', this.connection(now).online ? 'ACK_TIMEOUT' : 'DEVICE_OFFLINE', p.socketid, { cmd_id: p.cmd_id, device_id: p.device_id || this.deviceId }));
    }
    return messages;
  }

  login(msg, now) {
    const socket = msg.socketid;
    if (!socket) return { payload: { kind: 'auth', ok: false, reason: 'MISSING_SESSION' } };
    if (msg.payload?.action === 'LOGOUT') {
      this.sessions.delete(socket);
      return { socketid: socket, payload: { kind: 'auth', ok: false, reason: 'LOGGED_OUT' } };
    }
    let attempts = this.loginAttempts.get(socket);
    if (!attempts || now - attempts.started >= 60000) attempts = { started: now, count: 0 };
    this.loginAttempts.set(socket, attempts);
    if (++attempts.count > 5) return { socketid: socket, payload: { kind: 'auth', ok: false, reason: 'LOGIN_RATE_LIMIT', message: 'Bạn đã thử đăng nhập sai quá 5 lần. Vui lòng đợi 1 phút trước khi thử lại.' } };
    const p = msg.payload || {};
    if (!p.email || !p.password) {
      return { socketid: socket, payload: { kind: 'auth', ok: false, reason: 'MISSING_FIELDS', message: 'Vui lòng nhập đầy đủ email và mật khẩu.' } };
    }
    const verifyResult = this.verifyIdentity(p.email, p.password);
    const ok = verifyResult === true || (typeof verifyResult === 'object' && verifyResult?.ok === true);
    const reason = ok ? 'OK' : (typeof verifyResult === 'object' && verifyResult?.reason ? verifyResult.reason : 'INVALID_CREDENTIALS');
    const message = typeof verifyResult === 'object' && verifyResult?.message ? verifyResult.message : (ok ? 'Đăng nhập thành công.' : 'Thông tin đăng nhập không chính xác.');

    const deviceId = (typeof verifyResult === 'object' && verifyResult?.deviceId) ? verifyResult.deviceId : this.deviceId;
    const fullName = (typeof verifyResult === 'object' && verifyResult?.fullName) ? verifyResult.fullName : undefined;
    const role = (typeof verifyResult === 'object' && verifyResult?.role) ? verifyResult.role : 'customer';

    this.sessions.delete(socket);
    if (ok) {
      this.sessions.set(socket, { expires: now + this.sessionMs, simulation: false, email: p.email, deviceId, fullName, role });
      this.lastAuthenticatedEmail = p.email;
    }
    const shadow = ok ? this.getShadow(deviceId, now) : undefined;
    return {
      socketid: socket,
      payload: {
        kind: 'auth',
        ok,
        reason,
        message,
        email: ok ? p.email : undefined,
        deviceId: ok ? deviceId : undefined,
        fullName: ok ? fullName : undefined,
        role: ok ? role : undefined,
        device_state: shadow
      }
    };
  }

  heartbeat(msg, now) {
    let p;
    try { p = typeof msg.payload === 'string' ? JSON.parse(msg.payload) : msg.payload; } catch { return false; }
    if (!p || p.device_id !== this.deviceId || p.group_id !== this.groupId || p.is_simulation === true) return false;
    if (p.status === 'OFFLINE') {
      if (p.boot_id === this.device.bootId && p.connection_id === this.device.connectionId) this.device.online = false;
      return true;
    }
    // Retained ONLINE is historical; wait for a live heartbeat after every deploy/reconnect.
    if (msg.retain === true || !this.brokerOnline || p.status !== 'ONLINE' || typeof p.boot_id !== 'string' || !Number.isInteger(p.connection_id)) return false;
    if (p.time_synced && (!Number.isFinite(p.timestamp) || Math.abs(now / 1000 - p.timestamp) > 30)) return false;
    if (this.device.bootId && (p.boot_id !== this.device.bootId || p.connection_id !== this.device.connectionId) && this.pending) {
      this.pending.deadline = now; // A reboot invalidates an in-flight command.
    }
    this.device = { online: true, lastSeen: now, bootId: p.boot_id, connectionId: p.connection_id, rssi: p.rssi, ip: p.ip };
    return true;
  }

  normalize(msg) {
    const p = msg.payload;
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw Error('INVALID_COMMAND');
    let action = p.action, params = p.params || {};
    if (['EXTEND', 'RETRACT'].includes(action)) {
      params = { target: action === 'EXTEND' ? 'EXTENDED' : 'RETRACTED' }; action = 'SET_ROD';
    } else if (action === 'RESET_TIMER') action = 'RESET_COUNTER';
    else if (!action && p.mode !== undefined) { action = 'SET_MODE'; params = { mode: p.mode }; }
    else if (!action && p.fan !== undefined) { action = 'SET_FAN'; params = { state: p.fan === true ? 'ON' : p.fan === false ? 'OFF' : null }; }
    else if (!action && (p.light !== undefined || p.light_mode !== undefined)) {
      action = 'SET_LIGHT'; params = { mode: p.light_mode || 'MANUAL', state: p.light === true ? 'ON' : p.light === false ? 'OFF' : undefined };
    }
    let valid = false;
    switch (action) {
      case 'SET_ROD': valid = ['EXTENDED', 'RETRACTED'].includes(params.target); params = { target: params.target }; break;
      case 'SET_MODE': valid = ['AUTO', 'MANUAL'].includes(params.mode); params = { mode: params.mode }; break;
      case 'SET_FAN': valid = ['ON', 'OFF'].includes(params.state); params = { state: params.state }; break;
      case 'SET_LIGHT': valid = ['AUTO', 'MANUAL'].includes(params.mode) && (params.mode === 'AUTO' || ['ON', 'OFF'].includes(params.state)); params = { mode: params.mode, state: params.state }; break;
      case 'SET_DEMO_CONFIG': valid = typeof params.demo_fast_dry === 'boolean'; params = { demo_fast_dry: params.demo_fast_dry }; break;
      case 'RESET_COUNTER': valid = p.confirmed === true; params = {}; break;
    }
    if (!valid) throw Error(action === 'RESET_COUNTER' ? 'RESET_CONFIRMATION_REQUIRED' : 'INVALID_COMMAND');
    return { action, params };
  }

  command(msg, now) {
    const deny = reason => ({ feedback: this.result('REJECTED', reason, msg.socketid) });
    const session = this.sessions.get(msg.socketid);
    if (!session || now >= session.expires) return deny('UNAUTHENTICATED');
    if (msg.payload?.is_simulation === true || msg.topic?.includes('/sim/')) return deny('SIMULATION_ISOLATED');
    if (!this.connection(now).online) return deny('DEVICE_OFFLINE');
    if (this.pending) return deny('COMMAND_PENDING');
    let command;
    try { command = this.normalize(msg); } catch (e) { return deny(e.message); }
    const targetDeviceId = (session && session.deviceId) ? session.deviceId : this.deviceId;
    const cmd_id = this.id();
    const packet = { ...command, cmd_id, device_id: targetDeviceId, boot_id: this.device.bootId,
      connection_id: this.device.connectionId, issued_at: Math.floor(now / 1000), ttl_sec: 5 };
    this.pending = { cmd_id, socketid: msg.socketid, deadline: now + this.ackMs, boot_id: this.device.bootId, connection_id: this.device.connectionId, device_id: targetDeviceId };
    return { mqtt: { topic: `aerodry/g21/${targetDeviceId}/cmd`, payload: JSON.stringify(packet), qos: '0', retain: false },
      feedback: this.result('PENDING', 'WAITING_ACK', msg.socketid, { cmd_id, device_id: targetDeviceId }) };
  }

  ack(msg, now) {
    let p;
    try { p = typeof msg.payload === 'string' ? JSON.parse(msg.payload) : msg.payload; } catch { return null; }
    const pending = this.pending;
    if (msg.retain === true || !pending || now >= pending.deadline || !this.connection(now).online ||
      !p || (p.device_id !== this.deviceId && p.device_id !== pending.device_id) || p.boot_id !== pending.boot_id || p.connection_id !== pending.connection_id || p.cmd_id !== pending.cmd_id ||
      !['ACCEPTED', 'REJECTED', 'EXPIRED'].includes(p.status)) return null;
    this.pending = null;
    if (p.resulting_state) {
      this.updateShadow(p.device_id || pending.device_id, p.resulting_state, now, { persist: true });
    }
    return this.result(p.status, p.reason, pending.socketid, { cmd_id: p.cmd_id, resulting_state: p.resulting_state, device_id: p.device_id });
  }
}

module.exports = { ControlGateway };
