import {spawn} from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import {root} from './compile.mjs';
import {deploy} from './deploy.mjs';
import {startWeb} from './web.mjs';

process.chdir(root);

function checkFree(port) {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', () => reject(Error('Port ' + port + ' is occupied. Stop the previous local project first.')));
        server.listen(port, '127.0.0.1', () => server.close(resolve));
    });
}

async function isReady() {
    try {
        const response = await fetch('http://127.0.0.1:8545', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: []})
        });
        const json = await response.json();
        return json.result === '0x7a69';
    } catch {
        return false;
    }
}

try {
    await checkFree(8545);
    await checkFree(5173);
} catch (e) {
    console.error(e.message);
    process.exit(1);
}

const hardhat = path.join(root, 'node_modules/hardhat/dist/src/cli.js');
const child = spawn(process.execPath, [hardhat, 'node', '--hostname', '127.0.0.1', '--port', '8545'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
});

let web = null;
let stopping = false;

function stop() {
    if (stopping)
        return;

    stopping = true;
    web?.close();
    child.kill();
}

child.stdout.on('data', data => {
    if (data.toString().includes('Started HTTP'))
        console.log('Local JSON-RPC: http://127.0.0.1:8545 (chain 31337)');
});

child.stderr.on('data', data => process.stderr.write(data));

child.once('exit', code => {
    if (stopping)
        return;

    console.error('Local node stopped: ' + code);
    web?.close();
    process.exitCode = 1;
});

process.once('SIGINT', () => {
    stop();
    process.exit(0);
});

process.once('SIGTERM', () => {
    stop();
    process.exit(0);
});

try {
    let ready = false;

    for (let i = 0; i < 100 && !ready; i++) {
        if (child.exitCode !== null)
            throw Error('Hardhat could not start');

        ready = await isReady();

        if (!ready)
            await new Promise(resolve => setTimeout(resolve, 200));
    }

    if (!ready)
        throw Error('Local node did not become ready');

    await deploy();
    web = startWeb();

    console.log('Keep this terminal open. Ctrl+C stops both services.');
} catch (e) {
    stop();
    console.error(e.message);
    process.exitCode = 1;
}
