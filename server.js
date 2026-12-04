const express = require('express');
const axios = require('axios');
const app = express();

// Middleware to parse JSON bodies (for POST requests)
app.use(express.json());

// Middleware to allow requests from anywhere (CORS)
// This is crucial so your Roblox client (on a different device) can access this API
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    next();
});

const PORT = process.env.PORT || 3000;

// USE THE VERIFIED UNIVERSE ID
const STEAL_AN_EGG_UNIVERSE_ID = '10563114921'; 

let serverState = new Map();
let lastScanTime = 0;
// 15 seconds between scans to avoid 429 (Rate Limit) errors
const MIN_SCAN_INTERVAL = 15000; 

// Scoring Logic: Prioritize "Prime Zone" servers (3-5 players)
function calculateScore(server) {
    let score = 0;
    // Prime Zone: Best chance for rare eggs without being full
    if (server.playing >= 3 && server.playing <= 5) score += 100;
    else if (server.playing === 6) score += 50;
    
    // VIP Bonus
    if (server.vip) score += 50;
    
    // Age Bonus: Newer servers are better (eggs haven't been stolen yet)
    if (server.ageMinutes < 5) score += 30;
    
    server.score = score;
    return score;
}

// The Main Scanner Function
async function swarmScan() {
    const now = Date.now();
    // Prevent scanning too frequently
    if (now - lastScanTime < MIN_SCAN_INTERVAL) {
        return;
    }
    lastScanTime = now;

    try {
        console.log("[SWARM] Scanning Roblox API (/servers/public)...");
        
        // Define the two possible endpoints
    const endpoints = [
        `https://apis.roblox.com/games/v1/universes/${STEAL_AN_EGG_UNIVERSE_ID}/servers/public?limit=50&sortOrder=Asc`,
        `https://games.roblox.com/v1/games/${STEAL_AN_EGG_UNIVERSE_ID}/v2/servers?limit=50&sortOrder=Asc`
        
        const response = await axios.get(url, {
            params: { 
                limit: 50, 
                sortOrder: 'Asc' 
            },
            timeout: 5000,
            // Browser-like headers to prevent Roblox from blocking the request
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'application/json, text/plain, */*',
                'Accept-Language': 'en-US,en;q=0.9'
            }
        });
        
        // Check if data was returned
        if (!response.data || !response.data.data) {
            console.log("[SWARM] Roblox API returned empty data.");
            return;
        }

        const servers = response.data.data;
        const nowTime = Date.now();
        
        // Process each server
        servers.forEach(s => {
            if (!serverState.has(s.id)) {
                // New server found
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
                // Update existing server
                const server = serverState.get(s.id);
                server.playing = s.playing;
                server.ageMinutes = (nowTime - new Date(s.created).getTime()) / 60000;
                server.lastScanned = nowTime;
            }
            // Calculate score for this server
            calculateScore(serverState.get(s.id));
        });
        
        // Clean up dead servers (servers that are no longer in the API list)
        for (const [id] of serverState) {
            if (!servers.some(s => s.id === id)) {
                serverState.delete(id);
            }
        }
        console.log(`[SWARM] Scan complete. Active servers: ${serverState.size}`);
        
    } catch (err) {
        console.error("[SWARM] Scan Error:", err.message);
        if (err.response) {
            console.error("[SWARM] Roblox API Status:", err.response.status);
            console.error("[SWARM] Roblox API Data:", JSON.stringify(err.response.data).substring(0, 500));
            
            // If 429 (Rate Limited), wait 60 seconds before next scan
            if (err.response.status === 429) {
                console.log("[SWARM] Rate limited. Waiting 60 seconds before next scan.");
                lastScanTime = Date.now() - (MIN_SCAN_INTERVAL - 60000);
            }
        }
    }
}

// ─── API ENDPOINTS ─────────────────────────────────────────────

// 1. Root Route (So you don't get a 404 on the main page)
app.get('/', (req, res) => {
    res.json({ 
        status: 'EggHunter Pro Hub is running', 
        version: '1.0', 
        activeServers: serverState.size
    });
});

// 2. Health Check (For monitoring)
app.get('/health', (req, res) => {
    res.json({ 
        status: 'ok', 
        servers: serverState.size,
        timestamp: new Date().toISOString()
    });
});

// 3. Get Top Targets (The main data your Lua script needs)
app.get('/targets', (req, res) => {
    if (serverState.size === 0) {
        return res.json({ 
            targets: [], 
            message: 'No servers found yet. The scanner is still populating data.' 
        });
    }

    // Sort by score (highest first) and take top 10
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

// 4. Penalize a server (So the same server doesn't stay #1 forever)
app.post('/penalize', (req, res) => {
    const { jobId } = req.body;
    if (serverState.has(jobId)) {
        const server = serverState.get(jobId);
        server.score -= 20; // Reduce score
        res.json({ success: true, newScore: server.score });
    } else {
        res.json({ success: false, message: 'Job ID not found in state' });
    }
});

// ─── START THE SERVER ─────────────────────────────────────────

// Run the scanner every 10 seconds (the function itself has a 15s cooldown)
setInterval(swarmScan, 10000);
// Run once immediately on startup
swarmScan(); 

// Start the HTTP server
app.listen(PORT, () => {
    console.log(`🥚 EggHunter Pro running on port ${PORT}`);
});
