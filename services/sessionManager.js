const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const { client, clearChromiumLocks } = require('../client');

// ---- Log event session ----
// Disimpan di memori (ring buffer) dan di file JSONL supaya tetap ada setelah restart.
const LOG_DIR = path.join(__dirname, '..', 'logs');
const LOG_FILE = path.join(LOG_DIR, 'session-events.jsonl');
const MAX_LOGS = 200;
let logs = [];
let logSeq = 0;

try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    if (fs.existsSync(LOG_FILE)) {
        logs = fs.readFileSync(LOG_FILE, 'utf8')
            .split('\n').filter(Boolean).slice(-MAX_LOGS)
            .map((l) => { try { return JSON.parse(l); } catch (_) { return null; } })
            .filter(Boolean);
        logSeq = logs.reduce((m, l) => Math.max(m, l.id || 0), 0);
    }
} catch (e) {
    console.warn('Tidak bisa memuat log session:', e.message);
}

const addLog = (level, event, message) => {
    const entry = { id: ++logSeq, at: new Date().toISOString(), level, event, message };
    logs.push(entry);
    if (logs.length > MAX_LOGS) logs.shift();
    fs.appendFile(LOG_FILE, JSON.stringify(entry) + '\n', () => {});
    return entry;
};

// since = id log terakhir yang sudah dilihat pemanggil (untuk polling).
const getLogs = ({ limit = 50, since = 0, level } = {}) => {
    let out = logs.filter((l) => l.id > since);
    if (level) out = out.filter((l) => l.level === level);
    return out.slice(-limit);
};

// Status siklus hidup session WhatsApp yang dipantau lewat event client.
// INITIALIZING -> QR_REQUIRED -> AUTHENTICATED -> READY
// DISCONNECTED / AUTH_FAILURE bila sesi terputus atau gagal.
const state = {
    status: 'INITIALIZING',
    qr: null,           // string QR mentah dari whatsapp-web.js
    qrUpdatedAt: null,
    lastEvent: null,
    lastError: null,
    restarting: false,
};

const setStatus = (status, event) => {
    state.status = status;
    state.lastEvent = { event, at: new Date().toISOString() };
};

client.on('qr', (qr) => {
    state.qr = qr;
    state.qrUpdatedAt = new Date().toISOString();
    setStatus('QR_REQUIRED', 'qr');
    addLog('warn', 'qr', 'QR baru dibuat, akun perlu di-scan ulang');
});

client.on('authenticated', () => {
    state.qr = null;
    setStatus('AUTHENTICATED', 'authenticated');
    addLog('info', 'authenticated', 'Autentikasi berhasil, sesi tersimpan');
});

client.on('ready', () => {
    state.qr = null;
    state.lastError = null;
    setStatus('READY', 'ready');
    addLog('info', 'ready', `Client siap${client.info?.wid?.user ? ' (' + client.info.wid.user + ')' : ''}`);
});

client.on('change_state', (st) => addLog('info', 'change_state', `State WhatsApp: ${st}`));

client.on('loading_screen', (percent, msg) => {
    if (percent === 0 || percent === 100) addLog('info', 'loading', `Loading ${percent}% - ${msg}`);
});

client.on('auth_failure', (msg) => {
    state.lastError = String(msg);
    setStatus('AUTH_FAILURE', 'auth_failure');
    addLog('error', 'auth_failure', `Autentikasi gagal: ${msg}`);
});

client.on('disconnected', (reason) => {
    state.qr = null;
    state.lastError = String(reason);
    setStatus('DISCONNECTED', 'disconnected');
    addLog('error', 'disconnected', `Terputus: ${reason}`);
});

const getSnapshot = () => ({
    status: state.status,
    ready: state.status === 'READY',
    qr_available: !!state.qr,
    qr_updated_at: state.qrUpdatedAt,
    restarting: state.restarting,
    last_event: state.lastEvent,
    last_error: state.lastError,
    account: state.status === 'READY' && client.info
        ? {
            pushname: client.info.pushname,
            phone: client.info.wid?.user,
            platform: client.info.platform,
        }
        : null,
});

const getQr = async () => {
    if (!state.qr) return null;
    return {
        qr: state.qr,
        // data URL PNG, siap dipakai di <img src="...">
        image: await QRCode.toDataURL(state.qr, { margin: 2, width: 320 }),
        updated_at: state.qrUpdatedAt,
    };
};

// Jalankan client dengan percobaan ulang otomatis. Kegagalan sesaat (mis. "Execution context was destroyed"
// karena WhatsApp Web me-reload halaman saat sesi dipulihkan) biasanya hilang di percobaan berikutnya.
const MAX_START_ATTEMPTS = 4;
let startToken = 0;

const startClient = (attempt = 1, token = ++startToken) => {
    clearChromiumLocks();
    if (attempt > 1) addLog('info', 'initialize_retry', `Percobaan ${attempt}/${MAX_START_ATTEMPTS}`);

    // Tidak di-await: initialize baru selesai setelah QR di-scan / sesi pulih.
    client.initialize().catch(async (err) => {
        if (token !== startToken) return; // sudah digantikan restart/logout yang lebih baru
        state.lastError = err.message;
        addLog('error', 'initialize_error', `Gagal initialize (${attempt}/${MAX_START_ATTEMPTS}): ${err.message}`);
        console.error('Failed to initialize WhatsApp client:', err);

        if (attempt >= MAX_START_ATTEMPTS) {
            setStatus('AUTH_FAILURE', 'initialize_error');
            addLog('error', 'initialize_giveup', 'Menyerah setelah beberapa percobaan. Coba Restart dari admin.');
            return;
        }

        try { await client.destroy(); } catch (_) { /* sudah mati */ }
        await new Promise((r) => setTimeout(r, 10000 * attempt));
        if (token !== startToken) return;
        setStatus('INITIALIZING', 'initialize_retry');
        startClient(attempt + 1, token);
    });
};

// Matikan browser lama lalu mulai ulang client supaya QR baru muncul.
const reinitialize = async () => {
    startToken++; // batalkan percobaan ulang yang masih menunggu
    try { await client.destroy(); } catch (_) { /* sudah mati */ }
    state.qr = null;
    setStatus('INITIALIZING', 'reinitialize');
    addLog('info', 'reinitialize', 'Client dimulai ulang');
    startClient();
};

const guard = async (fn) => {
    if (state.restarting) {
        const err = new Error('Another session operation is in progress');
        err.code = 'BUSY';
        throw err;
    }
    state.restarting = true;
    try {
        return await fn();
    } finally {
        state.restarting = false;
    }
};

// Logout dari akun WhatsApp (sesi lokal dihapus), lalu siapkan QR baru untuk akun lain/akun sama.
const logoutAndReset = () => guard(async () => {
    addLog('warn', 'logout', 'Logout diminta via API');
    try {
        await client.logout();
    } catch (e) {
        addLog('warn', 'logout_warning', e.message);
        // Jika sesi sudah tidak valid, logout bisa gagal; tetap lanjut reset.
        console.warn('logout warning:', e.message);
    }
    await reinitialize();
});

// Mulai ulang tanpa logout: sesi tersimpan dipakai lagi. Berguna jika client macet.
const restart = () => guard(reinitialize);

module.exports = { startClient, addLog, getLogs, getSnapshot, getQr, logoutAndReset, restart };
