const http = require('http');
const axios = require('axios');

// Use port 7861 to avoid conflict with Gradio (7860)
const PORT = 7861;
const STEAL_AN_EGG_UNIVERSE_ID = '2689377659'; // Replace with actual ID

let serverState = new Map();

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
        const response = await axios.get(`https://games.roblox.com/v1/games/${STEAL_AN_EGG_UNIVERSE_ID}/v2/servers`, {
            params: { universeId: STEAL_AN_EGG_UNIVERSE_ID, limit: 50, sortOrder: 'Asc' }
        });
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
        for (const [id] of serverState) {
            if (!servers.some(s => s.id === id)) serverState.delete(id);
        }
    } catch (err) {
        console.error("[SWARM] Scan Error:", err.message);
    }
}

const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
        let url = req.url;
        let data = {};
        if (body) {
            try { data = JSON.parse(body); } catch (e) {}
        }
        if (url === '/health') {
            return res.end(JSON.stringify({ status: 'ok', servers: serverState.size }));
        }
        if (url === '/targets') {
            const topTargets = [...serverState.values()]