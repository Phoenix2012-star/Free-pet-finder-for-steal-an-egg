const express = require('express');
const axios = require('axios');
const app = express();

// Middleware to parse JSON bodies (for POST requests)
app.use(express.json());

// Middleware to allow requests from anywhere (CORS)
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    next();
});

// Use the port provided by Render, or 3000 if local
const PORT = process.env.PORT || 3000;

// REPLACE THIS WITH THE ACTUAL STEAL AN EGG UNIVERSE ID
// You can find this by looking at the game URL or using a Roblox API explorer
const STEAL_AN_EGG_UNIVERSE_ID = '2689377659'; 

let serverState = new Map();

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
    try {
        console.log("[SWARM] Scanning Roblox API...");
        const response = await axios.get(`https://games.roblox.com/v1/games/${STEAL_AN_EGG_UNIVERSE_ID}/v2/servers`, {
            params: { universeId: STEAL_AN_EGG_UNIVERSE_ID, limit: 50, sortOrder: 'Asc' }
        });
        
        if (!response.data || !response.data.data) {
            console.log("[SWARM] Roblox API returned empty data.");
            return;
        }

        const servers = response.data.data;
        const now = Date.now();
        
        servers.forEach(s => {
            if (!serverState.has(s.id)) {
                serverState.set(s.id, {
                    jobId: s.id,
                    playing: s.playing,
                    maxPlayers: s.maxPlayers,
                    vip: s.vip,
                    score: 0,
                    ageMinutes: (now - new Date(s.created).getTime()) / 60000,
                    lastScanned: now
                });
            } else {
                const server = serverState.get(s.id);
                server.playing = s.playing;
                server.ageMinutes = (now - new Date(s.created).getTime()) / 60000;
                server.lastScanned = now;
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
        console.error("[SWARM] Scan Error:", err.message);
        if (err.response) {
            console.error("[SWARM] Roblox API Response:", err.response.status, err.response.data);
        }
    }
}

// API ENDPOINTS

// 1. Root Route (So you don't get a 404 on the main page)
app.get('/', (req, res) => {
    res.json({ 
        status: 'EggHunter Pro Hub is running', 
        version: '1.0', 
        endpoints: {
            health: '/health',
            targets: '/targets',
            penalize: '/penalize (POST)'
        }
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

// 4. Penalize a server (so it doesn't stay #1 forever)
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

// Start the scanner loop (every 2 seconds)
setInterval(swarmScan, 2000);
swarmScan(); // Run once immediately

// Start the server
app.listen(PORT, () => {
    console.log(`🥚 EggHunter Pro running on port ${PORT}`);
});