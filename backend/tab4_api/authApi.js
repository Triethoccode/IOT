'use strict';
/**
 * Tab 4 — REST API Backend (Nhóm 4A): Xác thực & Quên mật khẩu qua Email OTP.
 */
function requestOtp(msg, flow, global, node) {
    const auth = global.get("aeroDryAuth");
    const email = msg.payload?.email || msg.req?.body?.email;
    if (!auth) {
        msg.payload = { ok: false, reason: "SERVICE_UNAVAILABLE", message: "Dịch vụ xác thực chưa sẵn sàng." };
        msg.statusCode = 500;
        return msg;
    }
    auth.requestOtp(email)
        .then(res => {
            msg.payload = res;
            msg.statusCode = res.ok ? 200 : (res.reason === "EMAIL_NOT_FOUND" ? 404 : 400);
            node.send(msg);
            node.done();
        })
        .catch(err => {
            msg.payload = { ok: false, reason: "SERVER_ERROR", message: err.message };
            msg.statusCode = 500;
            node.send(msg);
            node.done();
        });
    return;
}

function resetPassword(msg, flow, global, node) {
    const auth = global.get("aeroDryAuth");
    const email = msg.payload?.email || msg.req?.body?.email;
    const otp = msg.payload?.otp || msg.req?.body?.otp;
    const newPassword = msg.payload?.newPassword || msg.req?.body?.newPassword;
    if (!auth) {
        msg.payload = { ok: false, reason: "SERVICE_UNAVAILABLE", message: "Dịch vụ xác thực chưa sẵn sàng." };
        msg.statusCode = 500;
        return msg;
    }
    const res = auth.resetPassword(email, otp, newPassword);
    msg.payload = res;
    msg.statusCode = res.ok ? 200 : 400;
    return msg;
}

module.exports = {
    requestOtp,
    resetPassword,
};
