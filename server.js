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
const STEAL_AN_EGG_UNIVERSE_ID = '10563114921';

let serverState = new Map();
let lastScanTime = 0;

function calculateScore(server) {
    let score = 0;
    if (server.playing >= 3 && server.playing <= 5) score += 100;
    else if (server.playing === 6) score += 50;
    if (server.vip) score += 50;
    server.score = score;
    return score;
}

async function swarmScan() {
    const now = Date.now();
    if (now - lastScanTime < 10000) return;
    lastScanTime = now;

    try {
        const url = "https://games.roblox.com/v1/games/" + STEAL_AN_EGG_UNIVERSE_ID + "/servers/public?limit=50&sortOrder=Asc";
        console.log("[SWARM] Requesting: " + url);
        
        const response = await axios.get(url, {
            timeout: 5000,
            headers: { 'User-Agent': 'EggHunterPro/1.0' }
        });

        if (response.data && response.data.data) {
            const servers = response.data.data;
            servers.forEach(s => {
                serverState.set(s.id, {
                    jobId: s.id,
                    playing: s.playing,
                    maxPlayers: s.maxPlayers,
                    vip: s.vip,
                    score: 0,
                    ageMinutes: 0,
                    lastScanned: Date.now()
                });
                calculateScore(serverState.get(s.id));
            });
            console.log("[SWARM] Success. Found " + servers.length + " servers.");
        } else {
            console.log("[SWARM] API returned no data.");
        }
    } catch (err) {
        console.error("[SWARM] Error: " + (err.response ? err.response.status + " " + JSON.stringify(err.response.data) : err.message));
    }
}

app.get('/', (req, res) => res.json({ status: 'ok', activeServers: serverState.size }));
app.get('/health', (req, res) => res.json({ status: 'ok', servers: serverState.size }));
app.get('/targets', (req, res) => {
    const topTargets = [...serverState.values()]
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map(t => ({ jobId: t.jobId, playing: t.playing, score: t.score, vip: t.vip }));
    res.json({ targets: topTargets });
});
app.post('/penalize', (req, res) => {
    const { jobId } = req.body;
    if (serverState.has(jobId)) {
        const server = serverState.get(jobId);
        server.score -= 20;
        res.json({ success: true });
    } else {
        res.json({ success: false });
    }
});

setInterval(swarmScan, 20000);
swarmScan();
app.listen(PORT, () => console.log("EggHunter Pro running on " + PORT));
