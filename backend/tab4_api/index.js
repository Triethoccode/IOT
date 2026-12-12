'use strict';

const { requestOtp, resetPassword } = require('./authApi');
const { queryHistory24h, getThingSpeakFeeds } = require('./analyticsApi');
const { getAdminOverview, lookupAdminUser, provisionAdminUser } = require('./adminApi');
const { getPushSaferQr, updateDeviceActuators, triggerAlertDemo } = require('./deviceApi');

module.exports = {
    requestOtp,
    resetPassword,
    queryHistory24h,
    getThingSpeakFeeds,
    getAdminOverview,
    lookupAdminUser,
    provisionAdminUser,
    getPushSaferQr,
    updateDeviceActuators,
    triggerAlertDemo,
};
