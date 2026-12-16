const $ = id => document.getElementById(id);
const DAY = 24 * 3600;
const SEAT = ['laisva', 'rezervuota', 'atsisakyta', 'apmoketa', 'grazinta', 'skundas'];
const Booked = 1, Disputed = 5;

const sepolia = new URLSearchParams(location.search).has('sepolia');
let rpc, local;
let config, abi, reader, platform;
let wallet, account, writer;
let busy = false, pending = '';

const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const short = a => a.slice(0, 6) + '…' + a.slice(-4);
const eth = wei => ethers.formatEther(wei).replace(/\.0$/, '');
const when = ts => new Date(Number(ts) * 1000).toLocaleString('lt-LT', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});

function nameOf(address) {
    const known = config.accounts.find(a => same(a.address, address));
    return known ? known.name : short(address);
}

function status(text, kind = '', txHash = '') {
    $('status').textContent = text;
    $('status').className = kind;
    if (txHash && config.explorer)
        $('status').append(' ', el('a', {href: config.explorer + '/tx/' + txHash, target: '_blank', rel: 'noopener', textContent: 'Etherscan'}));
}

function errorText(e) {
    if (e?.code === 4001 || e?.code === 'ACTION_REJECTED') return 'Atmesta pinigineje. Transakcija neissiusta.';
    if (e?.reason) return 'Sutartis atmete: ' + e.reason;
    return e?.shortMessage ?? e?.message ?? String(e);
}

function el(tag, attrs = {}, ...children) {
    const node = Object.assign(document.createElement(tag), attrs);
    node.append(...children.filter(c => c !== null && c !== false));
    return node;
}

async function connect(provider, label) {
    const chainId = BigInt(await provider.request({method: 'eth_chainId'}));
    if (chainId !== BigInt(config.chainId)) {
        $('network').textContent = 'tinklas ' + chainId + ', reikia ' + config.chainId;
        throw Error('Pinigine yra tinkle ' + chainId + '. Perjunk i ' + config.chainName + ' (' + config.chainId + ').');
    }
    const signer = await new ethers.BrowserProvider(provider, undefined, {cacheTimeout: -1}).getSigner();
    wallet = provider;
    account = await signer.getAddress();
    writer = new ethers.Contract(config.address, abi, signer);
    $('account').textContent = label + ': ' + nameOf(account);
    $('network').textContent = config.chainName;
    await refresh();
    status('Prisijungta kaip ' + nameOf(account) + '.', 'good');
}

function testWallet(address) {
    return {
        async request({method, params = []}) {
            if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [address];
            if (method === 'eth_sendTransaction') await approve();
            return rpc.send(method, params);
        }
    };
}

function approve() {
    return new Promise((resolve, reject) => {
        $('approveText').textContent = pending + ' (' + nameOf(account) + ')';
        $('approve').returnValue = '';
        $('approve').addEventListener('close', () => $('approve').returnValue === 'yes' ? resolve() : reject({code: 4001}), {once: true});
        $('approve').showModal();
    });
}

async function connectMetaMask() {
    const mm = window.ethereum;
    if (!mm) throw Error('MetaMask nerastas. Naudok testine paskyra.');
    await mm.request({method: 'eth_requestAccounts'});
    const chainId = '0x' + config.chainId.toString(16);
    try {
        await mm.request({method: 'wallet_switchEthereumChain', params: [{chainId}]});
    } catch (e) {
        if (e.code !== 4902) throw e;
        await mm.request({method: 'wallet_addEthereumChain', params: [{chainId, chainName: config.chainName, rpcUrls: [config.rpcUrl],
            nativeCurrency: {name: 'ETH', symbol: 'ETH', decimals: 18}, blockExplorerUrls: config.explorer ? [config.explorer] : undefined}]});
    }
    await connect(mm, 'MetaMask');

    if (!mm.carpoolListening) {
        mm.carpoolListening = true;
        mm.on('accountsChanged', list => {
            if (wallet !== mm) return;
            if (!list.length) return disconnect('MetaMask atjungta.');
            connect(mm, 'MetaMask').catch(e => disconnect(errorText(e)));
        });
        mm.on('chainChanged', () => wallet === mm && connect(mm, 'MetaMask').catch(e => disconnect(errorText(e))));
    }
}

function disconnect(reason) {
    account = writer = null;
    $('account').textContent = 'Neprisijungta';
    status(reason, 'bad');
    refresh().catch(() => {});
}

async function send(label, method, args, value) {
    if (!writer) return status('Pirma prisijunk.', 'bad');
    if (busy) return status('Palauk, kol baigsis ankstesne transakcija.', 'bad');
    busy = true;
    pending = label;
    try {
        status('Patvirtink pinigineje: ' + label);
        const tx = await writer[method](...args, value ? {value} : {});
        status('Issiusta ' + short(tx.hash) + ', laukiama bloko…');
        const receipt = await tx.wait();
        status(label + ': patvirtinta bloke ' + receipt.blockNumber + ' (gas ' + receipt.gasUsed + ').', 'good', receipt.hash);
    } catch (e) {
        status(errorText(e), 'bad');
    }
    busy = false;
    await refresh().catch(e => status('Nepavyko atnaujinti: ' + errorText(e), 'bad'));
}

async function refresh() {
    const now = (await rpc.getBlock('latest')).timestamp;
    $('chainTime').textContent = when(now);

    const tickets = [];
    for (let id = Number(await reader.tripCount()); id >= 1; id--) {
        const t = await reader.trips(id);
        const people = [...await reader.getPassengers(id)];
        const seats = await Promise.all(people.map(p => reader.seat(id, p).then(Number)));
        tickets.push(ticket(id, t, people, seats, now));
    }
    $('trips').replaceChildren(...tickets);
    $('balance').textContent = account ? eth(await reader.balance(account)) : '0';
}

function ticket(id, t, people, seats, now) {
    const next = now + 1;
    const departure = Number(t.departure);
    const departed = next >= departure;
    const reviewOver = next > departure + DAY;
    const isDriver = same(account, t.driver);
    const isPlatform = same(account, platform);
    const mySeat = seats[people.findIndex(p => same(p, account))] ?? 0;
    const showAll = $('showAll').checked;

    const act = (text, allowed, run, ghost = false) => (allowed || showAll) && account
        ? el('button', {textContent: text, className: (ghost ? 'ghost' : '') + (allowed ? '' : ' no'), onclick: run})
        : null;

    const fee = next + DAY <= departure ? 0n : t.price / 2n;
    const open = !t.cancelled && !departed;

    const stub = el('div', {className: 'stub'},
        act('Rezervuoti uz ' + eth(t.price) + ' ETH', open && mySeat === 0 && !isDriver && !isPlatform && t.taken < t.seats,
            () => send('Rezervacija #' + id, 'book', [id], t.price)),
        act('Atsisakyti vietos (grazins ' + eth(t.price - fee) + ' ETH)', open && mySeat === Booked,
            () => send('Atsisakymas #' + id, 'cancelSeat', [id]), true),
        act('Patvirtinti kelione', departed && mySeat === Booked,
            () => send('Patvirtinimas #' + id, 'confirmRide', [id])),
        act('Pranesti apie problema', departed && !reviewOver && mySeat === Booked,
            () => send('Skundas #' + id, 'reportProblem', [id]), true),
        act('Atsaukti kelione', open && isDriver,
            () => send('Keliones #' + id + ' atsaukimas', 'cancelTrip', [id]), true));

    if (!stub.children.length)
        stub.append(el('p', {className: 'hint', textContent: t.cancelled ? 'Kelione atsaukta, keleiviams grazinta.' : departed ? (reviewOver ? 'Laukimo laikas baigesi.' : 'Kelione vyksta, keleiviai turi 24 h.') : account ? 'Siai kelionei tu veiksmu neturi.' : 'Prisijunk, kad galetum rezervuoti.'}));

    const list = el('ul', {className: 'people'}, ...people.map((p, i) => el('li', {},
        el('span', {textContent: nameOf(p)}),
        el('span', {},
            el('span', {className: 'tag', textContent: SEAT[seats[i]]}), ' ',
            act('Pasiimti', seats[i] === Booked && reviewOver && isDriver, () => send('Mokejimas uz ' + nameOf(p), 'claimPayment', [id, p]), true),
            act('Grazinti', seats[i] === Disputed && isPlatform, () => send('Grazinimas ' + nameOf(p), 'resolve', [id, p, true]), true),
            act('Vairuotojui', seats[i] === Disputed && isPlatform, () => send('Sprendimas vairuotojui', 'resolve', [id, p, false]), true)))));

    const holders = people.filter((p, i) => [Booked, 3, Disputed].includes(seats[i]));
    const squares = Array.from({length: Number(t.seats)}, (_, i) =>
        el('i', {className: !holders[i] ? '' : same(holders[i], account) ? 'mine' : 'taken'}));

    return el('article', {className: 'ticket' + (t.cancelled ? ' cancelled' : '')},
        el('div', {},
            el('div', {className: 'route', textContent: t.route}),
            el('div', {className: 'muted', textContent: '#' + id + ' · ' + when(departure) + (departed ? ' · isvyko' : '') + ' · ' + eth(t.price) + ' ETH vieta · vairuoja ' + nameOf(t.driver)}),
            el('div', {className: 'seats', title: Number(t.taken) + ' is ' + Number(t.seats) + ' vietu uzimta'}, ...squares),
            people.length ? list : null),
        stub);
}

$('connectMetaMask').onclick = () => connectMetaMask().catch(e => status(errorText(e), 'bad'));
$('withdraw').onclick = () => send('Atsiemimas', 'withdraw', []);
$('showAll').onchange = () => refresh();

$('newTrip').onsubmit = async e => {
    e.preventDefault();
    const now = (await rpc.getBlock('latest')).timestamp;
    const route = $('route').value.trim(), hours = Number($('hours').value), seats = Number($('seats').value);
    let price = 0n;
    try { price = ethers.parseEther($('price').value.trim()); } catch {}

    const bytes = new TextEncoder().encode(route).length;
    if (bytes < 1 || bytes > 64) return status('Marsrutas turi buti 1-64 baitu (lietuviska raide = 2 baitai).', 'bad');
    if (!(hours > 0)) return status('Isvykimas turi buti po teigiamo valandu skaiciaus.', 'bad');
    if (price <= 0n) return status('Kaina turi buti teigiamas skaicius ETH, pvz. 0.01', 'bad');
    if (!Number.isInteger(seats) || seats < 1 || seats > 8) return status('Vietu skaicius turi buti sveikasis nuo 1 iki 8.', 'bad');

    send('Kelione ' + route, 'createTrip', [route, now + Math.round(hours * 3600), price, seats]);
};

for (const b of document.querySelectorAll('[data-hours]'))
    b.onclick = async () => {
        await rpc.send('evm_increaseTime', [Number(b.dataset.hours) * 3600]);
        await rpc.send('evm_mine', []);
        await refresh();
    };

try {
    const load = file => fetch(file, {cache: 'no-store'}).then(r => r.ok ? r.json() : Promise.reject(Error(file + ' nerastas')));
    config = await load(sepolia ? 'deployment-sepolia.json' : 'deployment.json');
    abi = (await load('Carpool.json')).abi;
    local = config.chainId === 31337;
    rpc = new ethers.JsonRpcProvider(config.rpcUrl, undefined, {cacheTimeout: -1, pollingInterval: local ? 500 : 4000});
    $('chain').textContent = config.chainName;
    $('testAccounts').hidden = !local;
    for (const b of document.querySelectorAll('[data-hours]')) b.hidden = !local;
    reader = new ethers.Contract(config.address, abi, rpc);
    platform = await reader.platform();
    for (const a of config.accounts)
        $('testAccounts').append(el('button', {className: 'ghost', textContent: a.name, title: a.address,
            onclick: () => connect(testWallet(a.address), 'Testine').catch(e => status(errorText(e), 'bad'))}));

    rpc.on('block', () => !busy && !document.activeElement?.matches('input') && refresh().catch(() => {}));
    await refresh();
    status(local ? 'Prisijunk per MetaMask arba pasirink testine paskyra.' : 'Prisijunk per MetaMask (' + config.chainName + ').');
} catch (e) {
    status('Sutartis nerasta: ' + errorText(e) + '. Paleisk ' + (sepolia ? 'npm run deploy:sepolia' : 'npm run local') + '.', 'bad');
}
