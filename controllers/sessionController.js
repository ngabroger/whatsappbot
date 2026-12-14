const session = require('../services/sessionManager');

const getStatus = (req, res) => {
    res.json({ success: true, session: session.getSnapshot() });
};

const getQr = async (req, res) => {
    try {
        const snap = session.getSnapshot();
        if (snap.ready) {
            return res.status(409).json({
                success: false,
                message: 'Akun sudah terhubung, tidak perlu QR. Logout dulu untuk verifikasi ulang.',
                session: snap,
            });
        }
        const qr = await session.getQr();
        if (!qr) {
            return res.status(404).json({
                success: false,
                message: 'QR belum tersedia. Coba lagi beberapa detik.',
                session: snap,
            });
        }
        res.json({ success: true, status: snap.status, ...qr });
    } catch (e) {
        res.status(500).json({ success: false, message: 'Gagal membuat QR', error: e.message });
    }
};

const getLogs = (req, res) => {
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    const since = parseInt(req.query.since, 10) || 0;
    const level = ['info', 'warn', 'error'].includes(req.query.level) ? req.query.level : undefined;
    const logs = session.getLogs({ limit, since, level });
    res.json({ success: true, count: logs.length, logs });
};

const handleOp = (op, okMessage) => async (req, res) => {
    try {
        await op();
        res.json({ success: true, message: okMessage, session: session.getSnapshot() });
    } catch (e) {
        const status = e.code === 'BUSY' ? 409 : 500;
        res.status(status).json({ success: false, message: e.message });
    }
};

const logout = handleOp(
    session.logoutAndReset,
    'Logout berhasil. Ambil QR baru lewat GET /api/session/qr lalu scan.'
);

const restart = handleOp(session.restart, 'Client dimulai ulang.');

module.exports = { getLogs, getStatus, getQr, logout, restart };
