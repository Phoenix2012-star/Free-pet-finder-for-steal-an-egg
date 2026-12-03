const express = require('express');
const axios = require('axios');
const app = express();

// Middleware to parse JSON bodies
app.use(express.json());

// Middleware to allow requests from anywhere (CORS)
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    next();
});

const PORT = process.env.PORT || 3000;

// REPLACE THIS WITH THE CORRECT UNIVERSE ID
const STEAL_AN_EGG_UNIVERSE_ID = '10563114921'; 

let serverState = new Map();
let lastScanTime = 0;
const MIN_SCAN_INTERVAL = 10000; // Minimum 10 seconds between scans

// Scoring: We want servers with 3-5 players (Prime Zone)
function calculateScore(server) {
    let score = 0;
    if (server.playing >= 3 && server.playing <= 5) score += 100;
    else if (server.playing === 6) score += 50;
    if (server.vip) score += 50;
    if (server.ageMinutes < 5) score += 30;
    server.score = score;
    return score;
}

async function swarmScan() {
    // Prevent scanning too frequently
    const now = Date.now();
    if (now - lastScanTime < MIN_SCAN_INTERVAL) {
        return;
    }
    lastScanTime = now;

    // Try multiple API endpoints until one works
    const endpoints = [
        `https://games.roblox.com/v1/games/${STEAL_AN_EGG_UNIVERSE_ID}/v2/servers?limit=50&sortOrder=Asc`,
        `https://games.roblox.com/v1/games/${STEAL_AN_EGG_UNIVERSE_ID}/v2/servers?limit=50`,
        `https://apis.roblox.com/games/v1/universes/${STEAL_AN_EGG_UNIVERSE_ID}/servers?limit=50`
    ];

    let servers = null;
    let successfulEndpoint = null;

    for (const url of endpoints) {
        try {
            console.log(`[SWARM] Trying endpoint: ${url}`);
            const response = await axios.get(url, {
                timeout: 5000,
                headers: {
                    'User-Agent': 'EggHunterPro/1.0'
                }
            });
            
            if (response.data && response.data.data) {
                servers = response.data.data;
                successfulEndpoint = url;
                console.log(`[SWARM] Success with endpoint: ${url}`);
                break; // Stop trying other endpoints
            }
        } catch (err) {
            console.log(`[SWARM] Endpoint failed: ${err.response ? err.response.status : err.message}`);
        }
    }

    if (!servers) {
        console.error("[SWARM] All endpoints failed. No servers found.");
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
        console.log(`[SWARM] Scan complete. Active servers: ${serverState.size}`);
    } catch (err) {
        console.error("[SWARM] Processing Error:", err.message);
    }
}

// API ENDPOINTS

// 1. Root Route
app.get('/', (req, res) => {
    res.json({ 
        status: 'EggHunter Pro Hub is running', 
        version: '1.0', 
        activeServers: serverState.size
    });
});

// 2. Health Check
app.get('/health', (req, res) => {
    res.json({ 
        status: 'ok', 
        servers: serverState.size,
        timestamp: new Date().toISOString()
    });
});

// 3. Get Top Targets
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

// 4. Penalize a server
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

// Start the scanner loop (every 10 seconds)
setInterval(swarmScan, 10000);
swarmScan(); // Run once immediately

// Start the server
app.listen(PORT, () => {
    console.log(`🥚 EggHunter Pro running on port ${PORT}`);
});