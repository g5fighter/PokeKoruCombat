const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const readline = require('node:readline');
const { randomUUID } = require('node:crypto');
const createSoloGame = require('./modulos/PokeKoruCombat/clases/solo');
const connectTwitch = require('./scripts/solo-twitch');

const demo = process.argv.includes('--demo');
const assets = path.join(__dirname, 'modulos/PokeKoruCombat');
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

async function main() {
    const token = process.env.TWITCH_ACCESS_TOKEN;
    const createViewerReward = process.argv[2] === '--create-viewer-reward';
    if (process.argv[2] === '--create-reward' || createViewerReward) {
        const createCost = Number(process.argv[3]);
        if (!Number.isSafeInteger(createCost) || createCost < 1) {
            throw new Error('Usage: node solo.js ' + process.argv[2] + ' <positive points cost>');
        }
        const { rewardId } = await connectTwitch({ token, createCost, createViewerReward });
        const key = createViewerReward ? 'TWITCH_VIEWER_REWARD_ID' : 'TWITCH_REWARD_ID';
        console.log(`Add this to .env: ${key}=${rewardId}`);
        return;
    }

    const twitch = demo ? {
        say: console.log,
        settle: (redemption, status) => console.log(`Demo redemption ${redemption.id}: ${status}`)
    } : await connectTwitch({
        token,
        rewardId: process.env.TWITCH_REWARD_ID,
        viewerRewardId: process.env.TWITCH_VIEWER_REWARD_ID
    });
    const clients = new Set();
    let state = null;
    const game = createSoloGame({
        demo,
        dataFile: path.join(__dirname, 'public/data', demo ? 'solo-demo.json' : 'players.json'),
        publish(nextState) {
            state = nextState;
            const event = `data: ${JSON.stringify(state)}\n\n`;
            clients.forEach(client => client.write(event));
        },
        say: twitch.say,
        settle: twitch.settle
    });

    const files = new Map([
        ['/', ['text/html; charset=utf-8', fs.readFileSync(path.join(assets, 'templates/solo-overlay.html'))]],
        ['/overlay.css', ['text/css; charset=utf-8', fs.readFileSync(path.join(assets, 'client-side/solo-overlay.css'))]],
        ['/fonts/PixelifySans.ttf', ['font/ttf', fs.readFileSync(path.join(assets, 'fonts/PixelifySans.ttf'))]],
        ['/overlay.js', ['text/javascript; charset=utf-8', fs.readFileSync(path.join(assets, 'client-side/solo-overlay.js'))]]
    ]);
    const server = http.createServer((request, response) => {
        if (request.method !== 'GET') {
            response.writeHead(405, { Allow: 'GET' }).end();
            return;
        }
        if (request.url === '/events') {
            response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
            response.write(`data: ${JSON.stringify(state)}\n\n`);
            clients.add(response);
            response.on('close', () => clients.delete(response));
            return;
        }
        const file = files.get(request.url);
        if (!file) {
            response.writeHead(404).end();
            return;
        }
        const [type, contents] = file;
        response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(contents);
    });
    server.on('error', error => {
        console.error(error.message);
        process.exitCode = 1;
    });
    server.listen(Number(process.env.PORT || 5000), '127.0.0.1', () => {
        console.log(`OBS Browser Source: http://127.0.0.1:${server.address().port}`);
        if (!demo) {
            twitch.listen(game);
            return;
        }
        console.log('Demo: type redeem and wait for the opening draw. Moves: !puños, !patada, !arriesgado, !magia.');
        console.log('When Koru Bot charges, type !bloqueo, then land a hit on your next turn.');
        console.log('For a viewer duel, type redeem rival and prefix the rival’s commands with rival.');
        const input = readline.createInterface({ input: process.stdin });
        input.on('line', line => {
            const command = line.trim().toLowerCase();
            if (command === 'redeem rival') {
                game.redeem({ id: randomUUID(), user_id: 'demo', user_login: 'demo_viewer', mode: 'viewer', user_input: 'rival' });
            } else if (command === 'redeem') {
                game.redeem({ id: randomUUID(), user_id: 'demo', user_login: 'demo_viewer' });
            } else if (command.startsWith('!') || command.startsWith('rival !')) {
                if (!state) {
                    console.log('No fight is active. Type redeem first to start one.');
                    return;
                }
                if (command.startsWith('rival ')) game.command('rival', command.slice(6), 'rival');
                else game.command('demo', command);
            } else if (command) {
                console.log('Type redeem to start. Pick a move when your turn appears.');
            }
        });
        input.on('close', () => {
            clients.forEach(client => client.end());
            server.close(() => process.exit(0));
        });
    });
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
