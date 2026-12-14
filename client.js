const fs = require('fs');
const path = require('path');
const { Client, LocalAuth} = require('whatsapp-web.js');
require('dotenv').config();

const AUTH_PATH = '.wwebjs_auth';

// Chromium meninggalkan Singleton* di profil bila proses/container mati mendadak. Di Docker hostname
// container berubah tiap dibuat ulang, jadi lock lama dianggap milik "komputer lain" dan browser gagal start.
// Aman dihapus selama hanya ada satu bot yang memakai folder session ini.
const clearChromiumLocks = () => {
    const sessionDir = path.resolve(AUTH_PATH, 'session');
    for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
        try {
            // force: lock biasanya symlink yang rusak, jadi existsSync tidak bisa dipakai.
            fs.rmSync(path.join(sessionDir, name), { force: true });
        } catch (e) {
            console.warn(`Tidak bisa menghapus ${name}:`, e.message);
        }
    }
};


const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;

const client = new Client({
    authStrategy: new LocalAuth({
        dataPath: AUTH_PATH
    }),
    puppeteer: {
        ...(executablePath ? { executablePath } : {}),
        headless: true,
        timeout: 120000,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--no-first-run',
            '--no-zygote',
            '--disable-extensions',
            '--disable-background-networking',
            '--disable-default-apps',
            '--disable-sync'
        ]
    }
})

module.exports = { client, clearChromiumLocks };