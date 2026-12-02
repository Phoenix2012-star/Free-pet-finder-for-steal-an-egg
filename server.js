const express = require('express');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 7861;
const PLACE_ID = 'REPLACE_WITH_PLACE_ID';

app.use(express.json());
app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
});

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
    if (!PLACE_ID || PLACE_ID === 'REPLACE_WITH_PLACE_ID') {
        console.warn('[SWARM] Set PLACE_ID before scanning.');
        return;
    }

    try {
        const response = await axios.get(
            `https://games.roblox.com/v1/games/${PLACE_ID}/servers/Public`,
            {
                params: {
                    limit: 50,
                    sortOrder: 'Asc'
                }
            }
        );

        const servers = response.data?.data || [];
        const now = Date.now();

        servers.forEach(s => {
            const ageMinutes = s.created ? (now - new Date(s.created).getTime()) / 60000 : 0;
            if (!serverState.has(s.id)) {
                serverState.set(s.id, {
                    jobId: s.id,
                    playing: s.playing,
                    maxPlayers: s.maxPlayers,
                    vip: false,
                    score: 0,
                    ageMinutes,
                    lastScanned: now
                });
            } else {
                const server = serverState.get(s.id);
                server.playing = s.playing;
                server.maxPlayers = s.maxPlayers;
                server.ageMinutes = ageMinutes;
                server.lastScanned = now;
            }
            calculateScore(serverState.get(s.id));
        });

        for (const [id] of serverState) {
            if (!servers.some(s => s.id === id)) serverState.delete(id);
        }
    } catch (err) {
        console.error('[SWARM] Scan Error:', err.message);
    }
}

app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok', servers: serverState.size });
});

app.get('/targets', (req, res) => {
    const topTargets = [...serverState.values()]
        .sort((a, b) => b.score - a.score)
        .slice(0, 20);
    res.status(200).json({ count: topTargets.length, targets: topTargets });
});

app.listen(PORT, () => {
    console.log(`[SERVER] Listening on port ${PORT}`);
    swarmScan();
    setInterval(swarmScan, 15000);
});
