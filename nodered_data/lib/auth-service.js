'use strict';

// Do di dời vị trí thư mục nên cần giữ lại file này để không bị lỗi khi nâng cấp Node-RED. Là bảng chỉ dẫn đến địa chỉ mới.
// Bridge re-export for backwards compatibility.
// Actual implementation is located in ./auth/auth-service.js
module.exports = require('./auth/auth-service');
