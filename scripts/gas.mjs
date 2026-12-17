import {network} from 'hardhat';
import {BrowserProvider, ContractFactory, parseEther, formatEther, formatUnits} from 'ethers';
import {compile} from './compile.mjs';

const connection = await network.connect('node');
const rpc = (method, params = []) => connection.provider.request({method, params});
const provider = new BrowserProvider(connection.provider, undefined, {cacheTimeout: -1});

const platform = await provider.getSigner(0);
const driver = await provider.getSigner(1);
const a = await provider.getSigner(2);
const b = await provider.getSigner(3);

const {abi, bytecode} = await compile();
const carpool = await new ContractFactory(abi, bytecode, platform).deploy(platform.address);
const price = parseEther('0.01');
const departure = (await provider.getBlock('latest')).timestamp + 3 * 86400;

const rows = [];

async function measure(action, call) {
    const receipt = await (await call).wait();
    const tx = await provider.getTransaction(receipt.hash);
    const fee = receipt.gasUsed * receipt.gasPrice;

    rows.push([action, receipt.gasUsed, receipt.gasPrice, fee, tx.value]);
}

await measure('createTrip', carpool.connect(driver).createTrip('Vilnius - Kaunas', departure, price, 3));
await measure('book (1-as keleivis)', carpool.connect(a).book(1, {value: price}));
await measure('book (2-as keleivis)', carpool.connect(b).book(1, {value: price}));
await measure('cancelSeat (anksti)', carpool.connect(b).cancelSeat(1));

await rpc('evm_setNextBlockTimestamp', [departure + 3600]);

await measure('confirmRide', carpool.connect(a).confirmRide(1));
await measure('withdraw (vairuotojas)', carpool.connect(driver).withdraw());

console.log('| Veiksmas | gasUsed | effectiveGasPrice | Mokestis, ETH | value, ETH |');
console.log('|---|---:|---:|---:|---:|');

for (const [action, gas, gasPrice, fee, value] of rows) {
    const gwei = formatUnits(gasPrice, 'gwei') + ' gwei';
    console.log('| `' + action + '` | ' + gas + ' | ' + gwei + ' | ' + formatEther(fee) + ' | ' + formatEther(value) + ' |');
}

const blockBefore = await provider.getBlockNumber();
const trip = await carpool.trips(1);
const blockAfter = await provider.getBlockNumber();

const data = carpool.interface.encodeFunctionData('trips', [1]);
const callGas = await provider.estimateGas({to: await carpool.getAddress(), data});

console.log('');
console.log('eth_call trips(1): ' + trip.route + ', uzimta ' + trip.taken + '/' + trip.seats);
console.log('blokas ' + blockBefore + ' -> ' + blockAfter + ', estimateGas ' + callGas);
