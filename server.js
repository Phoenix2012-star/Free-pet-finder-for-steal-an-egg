const express = require('express');
const axios = require('axios');
const app = express();

app.use(express.json());
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    next();
});

const PORT = process.env.PORT || 3000;
let serverState = new Map();
let activeUniverseId = null;
let gameName = "Steal an Egg";
let lastScanTime = 0;
const MIN_SCAN_INTERVAL = 15000;

function calculateScore(server) {
    let score = 0;
    if (server.playing >= 3 && server.playing <= 5) score += 100;
    else if (server.playing === 6) score += 50;
    if (server.vip) score += 50;
    if (server.ageMinutes < 5) score += 30;
    server.score = score;
    return score;
}

async function discoverUniverseId() {
    try {
        console.log(`[DISCOVER] Searching for "${gameName}"...`);
        const response = await axios.get(`https://apis.roblox.com/search/experiences`, {
            params: { query: gameName, limit: 10, sortOrder: "Relevant" },
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
        });
        if (!response.data || !response.data.data) return null;
        const games = response.data.data.sort((a, b) => (b.visitCount || 0) - (a.visitCount || 0));
        if (games.length === 0) return null;
        const topGame = games[0];
        console.log(`[DISCOVER] Found: ${topGame.name} (ID: ${topGame.universeId})`);
        return topGame.universeId;
    } catch (err) {
        console.error("[DISCOVER] Error:", err.message);
        return null;
    }
}

async function swarmScan() {
    const now = Date.now();
    if (now - lastScanTime < MIN_SCAN_INTERVAL) return;
    lastScanTime = now;

    if (!activeUniverseId) {
        activeUniverseId = await discoverUniverseId();
        if (!activeUniverseId) {
            lastScanTime = Date.now() - (MIN_SCAN_INTERVAL - 30000);
            return;
        }
    }

    try {
        console.log(`[SWARM] Scanning Universe: ${activeUniverseId}`);
        const url = `https://games.roblox.com/v1/games/${activeUniverseId}/v2/servers?limit=50&sortOrder=Asc`;
        const response = await axios.get(url, {
            timeout: 5000,
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
        });
        
        if (!response.data || !response.data.data) return;

        const servers = response.data.data;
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
        
        for (const [id] of serverState) {
            if (!servers.some(s => s.id === id)) {
                serverState.delete(id);
            }
        }
        console.log(`[SWARM] Active servers: ${serverState.size}`);
    } catch (err) {
        console.error("[SWARM] Scan Error:", err.message);
        if (err.response) {
            console.error("[SWARM] Status:", err.response.status);
            if (err.response.status === 429) {
                console.log("[SWARM] Rate limited. Waiting 60s.");
                lastScanTime = Date.now() - (MIN_SCAN_INTERVAL - 60000);
            }
        }
    }
}

app.get('/', (req, res) => {
    res.json({ 
        status: 'EggHunter Pro Hub is running', 
        activeUniverseId: activeUniverseId,
        activeServers: serverState.size
    });
});

app.get('/health', (req, res) => {
    res.json({ 
        status: 'ok', 
        servers: serverState.size,
        universeId: activeUniverseId,
        timestamp: new Date().toISOString()
    });
});

app.get('/targets', (req, res) => {
    if (serverState.size === 0) {
        return res.json({ 
            targets: [], 
            message: 'No servers found yet. The scanner is still populating data.' 
        });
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

app.post('/penalize', (req, res) => {
    const { jobId } = req.body;
    if (serverState.has(jobId)) {
        const server = serverState.get(jobId);
        server.score -= 20;
        res.json({ success: true, newScore: server.score });
    } else {
        res.json({ success: false, message: 'Job ID not found in state' });
    }
});

setInterval(swarmScan, 10000);
swarmScan(); 

app.listen(PORT, () => {
    console.log(`🥚 EggHunter Pro running on port ${PORT}`);
});