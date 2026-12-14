const API_ROUTES = {
    HOME: '/',
    
    // Message Routes - Simplified
    SEND_MESSAGE: '/api/send-message',           // Support both personal & group
    BROADCAST: '/api/broadcast',                 // Support both personal & group
    SEND_MESSAGE_MEDIA: '/api/send-message-media',
    SEND_PERSONAL_MESSAGE: '/api/send-personal-message', 
    
    // Document & Media (with file upload)
    SEND_DOCUMENT: '/api/send-document',
    SEND_MEDIA: '/api/send-media',
    

    // Group Routes
    GETALLGROUP: '/api/group',
    GETGROUPINFO: '/api/group/info/:groupId',
    
    // Session (verifikasi ulang akun)
    SESSION_STATUS: '/api/session/status',
    SESSION_QR: '/api/session/qr',
    SESSION_LOGS: '/api/session/logs',
    SESSION_LOGOUT: '/api/session/logout',
    SESSION_RESTART: '/api/session/restart',

    // Status
    STATUS: '/api/status',
    HEALTH: '/api/health'
}

const API_VERSION = {
    VERSION: process.env.VERSION || 'v0.01'
}

module.exports = {
    API_ROUTES,
    API_VERSION
};