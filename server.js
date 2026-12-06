const express = require('express');
const axios = require('axios');
const app = express();

// Middleware
app.use(express.json());
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    next();
});

const PORT = process.env.PORT || 3000;
const UNIVERSE_ID = '10563114921';

let serverState = new Map();
let lastScanTime = 0;
let cooldownUntil = 0;
const MIN_SCAN_INTERVAL = 20000; // 20 seconds

// Scoring Logic
function calculateScore(server) {
    let score = 0;
    if (server.playing >= 3 && server.playing <= 5) score += 100;
    else if (server.playing === 6) score += 50;
    if (server.vip) score += 50;
    if (server.ageMinutes < 5) score += 30;
    server.score = score;
    return score;
}

// The Scanner
async function swarmScan() {
    const now = Date.now();
    if (now < cooldownUntil) return;
    if (now - lastScanTime < MIN_SCAN_INTERVAL) return;
    lastScanTime = now;

    const url = `https://games.roblox.com/v1/games/${UNIVERSE_ID}/servers/Public?limit=50&sortOrder=Asc`;

    try {
        console.log(`[SWARM] Requesting: ${url}`);
        const response = await axios.get(url, {
            timeout: 8000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'application/json, text/plain, */*',
                'Accept-Language': 'en-US,en;q=0.9'
            }
        });

        const servers = response.data?.data || [];
        const nowTime = Date.now();
        const activeIds = new Set();

        servers.forEach(s => {
            activeIds.add(s.id);
            const ageMinutes = s.created ? (nowTime - new Date(s.created).getTime()) / 60000 : 0;

            if (!serverState.has(s.id)) {
                serverState.set(s.id, {
                    jobId: s.id,
                    playing: s.playing,
                    maxPlayers: s.maxPlayers,
                    vip: Boolean(s.vip),
                    score: 0,
                    ageMinutes,
                    lastScanned: nowTime
                });
            } else {
                const server = serverState.get(s.id);
                server.playing = s.playing;
                server.maxPlayers = s.maxPlayers;
                server.ageMinutes = ageMinutes;
                server.lastScanned = nowTime;
            }
            calculateScore(serverState.get(s.id));
        });

        // Clean up dead servers
        for (const [id] of serverState) {
            if (!activeIds.has(id)) {
                serverState.delete(id);
            }
        }

        console.log(`[SWARM] Success. Active servers: ${serverState.size}`);
    } catch (err) {
        const status = err.response?.status;
        if (status === 429) {
            cooldownUntil = Date.now() + 60000;
            console.error('[SWARM] Rate limited (429). Pausing scans for 60s.');
            return;
        }
        console.error('[SWARM] Error:', status ? `${status} ${JSON.stringify(err.response?.data || {})}` : err.message);
    }
}

// API ENDPOINTS

// 1. Root
app.get('/', (req, res) => {
    res.json({ status: 'EggHunter Pro Hub is running', activeServers: serverState.size });
});

// 2. Health
app.get('/health', (req, res) => {
    res.json({ status: 'ok', servers: serverState.size, timestamp: new Date().toISOString() });
});

// 3. Targets (The main data)
app.get('/targets', (req, res) => {
    if (serverState.size === 0) {
        return res.json({ targets: [], message: 'No servers found yet.' });
    }
    const topTargets = [...serverState.values()]
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map(t => ({
            jobId: t.jobId,
            playing: t.playing,
            score: t.score,
            vip: t.vip,
            ageMinutes: t.ageMinutes
        }));
    res.json({ targets: topTargets });
});

// 4. Penalize
app.post('/penalize', (req, res) => {
    const { jobId } = req.body;
    if (serverState.has(jobId)) {
        const server = serverState.get(jobId);
        server.score -= 20;
        res.json({ success: true, newScore: server.score });
    } else {
        res.json({ success: false, message: 'Job ID not found' });
    }
});

// Start
setInterval(swarmScan, MIN_SCAN_INTERVAL);
swarmScan();

app.listen(PORT, () => {
    console.log(`EggHunter Pro running on port ${PORT}`);
});
