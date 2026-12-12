'use strict';
/**
 * Tab 4 — REST API Backend (Nhóm 4C): Cổng Quản Trị Hệ Thống (Admin Portal).
 */
function getAdminOverview(msg, flow, global, node) {
    const auth = global.get("aeroDryAuth");
    const backend = global.get("aeroDryBackend");
    const firestore = backend?.firestoreService || backend?.firestore;
    const usersMap = auth ? auth.getAllUsers() : new Map();
    const users = [];
    for (const u of usersMap.values()) {
        users.push({
            email: u.email,
            fullName: u.fullName,
            role: u.role,
            deviceId: u.deviceId,
            assigned_devices: u.assigned_devices || [u.deviceId],
            pushsafer_device_id: u.pushsafer_device_id || ''
        });
    }
    if (firestore && typeof firestore.getAllDevices === 'function') {
        firestore.getAllDevices()
            .then(devs => {
                msg.payload = { ok: true, users, devices: devs };
                msg.statusCode = 200;
                node.send(msg);
                node.done();
            })
            .catch(() => {
                msg.payload = { ok: true, users, devices: [] };
                msg.statusCode = 200;
                node.send(msg);
                node.done();
            });
        return;
    }
    msg.payload = { ok: true, users, devices: [] };
    msg.statusCode = 200;
    return msg;
}

function lookupAdminUser(msg, flow, global, node) {
    const auth = global.get("aeroDryAuth");
    const body = msg.payload || msg.req?.body || {};
    const email = (body.email || '').trim().toLowerCase();
    if (!email) {
        msg.payload = { ok: false, reason: "MISSING_EMAIL", message: "Vui lòng cung cấp email." };
        msg.statusCode = 400;
        return msg;
    }
    const user = auth ? auth.getUser(email) : null;
    if (!user) {
        msg.payload = { ok: true, exists: false, message: "Email chưa tồn tại trên hệ thống." };
        msg.statusCode = 200;
        return msg;
    }
    msg.payload = {
        ok: true,
        exists: true,
        user: {
            email: user.email,
            fullName: user.fullName,
            role: user.role,
            deviceId: user.deviceId,
            assigned_devices: user.assigned_devices || [user.deviceId],
            pushsafer_device_id: user.pushsafer_device_id || ''
        }
    };
    msg.statusCode = 200;
    return msg;
}

function provisionAdminUser(msg, flow, global, node) {
    const auth = global.get("aeroDryAuth");
    const backend = global.get("aeroDryBackend");
    const body = msg.payload || msg.req?.body || {};

    const email = (body.email || '').trim().toLowerCase();
    const fullName = (body.fullName || 'Khách hàng AeroDry').trim();
    const role = body.role || 'customer';
    let assigned_devices = Array.isArray(body.assigned_devices) ? body.assigned_devices : [];
    if (body.deviceId && !assigned_devices.includes(body.deviceId)) {
        assigned_devices.push(body.deviceId);
    }
    assigned_devices = assigned_devices.map(d => String(d).trim()).filter(Boolean);
    if (!assigned_devices.length) assigned_devices = ['esp32_01'];
    const primaryDevice = assigned_devices[0];
    const password = body.password ? String(body.password).trim() : '';
    const keepExistingPassword = body.keepExistingPassword !== false;
    const sendEmail = body.sendEmail === true;
    const pushsaferDeviceId = body.pushsafer_device_id !== undefined
        ? String(body.pushsafer_device_id).trim()
        : (body.pushsaferDeviceId !== undefined ? String(body.pushsaferDeviceId).trim() : undefined);

    if (!email || !email.includes('@')) {
        msg.payload = { ok: false, reason: "INVALID_EMAIL", message: "Email không hợp lệ." };
        msg.statusCode = 400;
        return msg;
    }

    try {
        const saved = auth.saveUser({
            email,
            fullName,
            role,
            assigned_devices,
            deviceId: primaryDevice,
            password: password || undefined,
            keepExistingPassword,
            pushsafer_device_id: pushsaferDeviceId
        });

        const firestore = backend?.firestoreService || backend?.firestore;
        if (firestore) {
            const userId = email.replace(/[@.]/g, '_');
            firestore.setUserProfile(userId, {
                email,
                full_name: fullName,
                role,
                assigned_devices,
                device_id: primaryDevice,
                ...(pushsaferDeviceId ? { pushsafer_device_id: pushsaferDeviceId } : {})
            }).catch(e => console.warn('Lỗi Firestore setUserProfile:', e.message));

            for (const dev of assigned_devices) {
                firestore._saveDoc('devices', dev, {
                    device_id: dev,
                    owner_email: email,
                    owner_name: fullName,
                    status: 'ONLINE',
                    model: 'SmartBreeze Pro V1',
                    ...(pushsaferDeviceId ? { pushsafer_device_id: pushsaferDeviceId } : {}),
                    updated_at_ms: Date.now()
                }, true).catch(e => console.warn('Lỗi Firestore _saveDoc device:', e.message));
            }
        }

        if (sendEmail && auth.sendOnboardingEmail) {
            auth.sendOnboardingEmail({
                email,
                fullName,
                deviceId: primaryDevice,
                assigned_devices,
                password: password || null
            }).catch(e => console.warn('Lỗi gửi email bàn giao:', e.message));
        }

        msg.payload = {
            ok: true,
            message: 'Đã lưu và cấp phát thành công cho tài khoản ' + email + '!',
            user: {
                email: saved.email,
                fullName: saved.fullName,
                role: saved.role,
                assigned_devices: saved.assigned_devices,
                deviceId: saved.deviceId,
                pushsafer_device_id: saved.pushsafer_device_id || pushsaferDeviceId || ''
            }
        };
        msg.statusCode = 200;
        return msg;
    } catch (err) {
        msg.payload = { ok: false, reason: "PROVISION_FAILED", message: err.message };
        msg.statusCode = 500;
        return msg;
    }
}

module.exports = {
    getAdminOverview,
    lookupAdminUser,
    provisionAdminUser,
};
