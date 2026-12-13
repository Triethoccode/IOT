'use strict';
/**
 * Tab 2 — Control Gateway & Web UI: Các hàm tiện ích định dạng trạng thái kết nối MQTT Broker & Dashboard.
 */
function formatBrokerStatus(msg) {
    msg.topic = "$broker";
    return msg;
}

function formatConnectionStatus(msg) {
    msg.payload = msg.payload && msg.payload.online ? "ONLINE" : "OFFLINE / dữ liệu cũ";
    return msg;
}

module.exports = {
    formatBrokerStatus,
    formatConnectionStatus,
};
