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
const STEAL_AN_EGG_UNIVERSE_ID = '10563114921'; 

let serverState = new Map();
let lastScanTime = 0;
const MIN_SCAN_INTERVAL = 15000; // 15 seconds
let workingEndpoint = null;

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
    if (now - lastScanTime < MIN_SCAN_INTERVAL) return;
    lastScanTime = now;

    // Define endpoints to try
    const endpoints = [
        `https://apis.roblox.com/games/v1/universes/${STEAL_AN_EGG_UNIVERSE_ID}/servers/public?limit=50&sortOrder=Asc`,
        `https://games.roblox.com/v1/games/${STEAL_AN_EGG_UNIVERSE_ID}/v2/servers?limit=50&sortOrder=Asc`
    ];

    // If we know which one works, put it first
    if (workingEndpoint === 'apis') {
        endpoints.reverse();
    }

    let servers = null;

    for (const url of endpoints) {
        try {
            console.log(`[SWARM] Trying: ${url}`);
            const response = await axios.get(url, {
                timeout: 5000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'application/json, text/plain, */*',
                    'Accept-Language': 'en-US,en;q=0.9'
                }
            });
            
            if (response.data && response.data.data) {
                servers = response.data.data;
                workingEndpoint = url.includes('apis.roblox.com') ? 'apis' : 'games';
                console.log(`[SWARM] Success with: ${workingEndpoint}`);
                break;
            }
        } catch (err) {
            console.log(`[SWARM] Failed: ${err.response ? err.response.status : err.message}`);
            if (err.response && err.response.status === 429) {
                console.log("[SWARM] Rate limited. Waiting 60s.");
                lastScanTime = Date.now() - (MIN_SCAN_INTERVAL - 60000);
                return;
            }
        }
    }

    if (!servers) {
        console.error("[SWARM] All endpoints failed.");
        return;
    }

    try {
        const nowTime = Date.now();
        servers.forEach(s => {
            if (!serverState.has(s.id)) {
                serverState.set(s.id, {
                    jobId: s.id,
                    playing: s.playing,
                    maxPlayers: s.maxPlayers,
                    vip: s.vip,
                    score: 0,
                    ageMinutes: (nowTime - new Date(s.created).getTime()) / 60000,
                    lastScanned: nowTime
                });
            } else {
                const server = serverState.get(s.id);
                server.playing = s.playing;
                server.ageMinutes = (nowTime - new Date(s.created).getTime()) / 60000;
                server.lastScanned = nowTime;
            }
            calculateScore(serverState.get(s.id));
        });
        
        // Clean up dead servers
        for (const [id] of serverState) {
            if (!servers.some(s => s.id === id)) {
                serverState.delete(id);
            }
        }
        console.log(`[SWARM] Active servers: ${serverState.size}`);
    } catch (err) {
        console.error("[SWARM] Processing Error:", err.message);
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
setInterval(swarmScan, 10000);
swarmScan();

app.listen(PORT, () => {
    console.log(`🥚 EggHunter Pro running on port ${PORT}`);
});