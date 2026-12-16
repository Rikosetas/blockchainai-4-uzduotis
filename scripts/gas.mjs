import {network} from 'hardhat';
import {BrowserProvider, ContractFactory, parseEther, formatEther, formatUnits} from 'ethers';
import {compile} from './compile.mjs';

const connection = await network.connect('node');
const rpc = (method, params = []) => connection.provider.request({method, params});
const provider = new BrowserProvider(connection.provider, undefined, {cacheTimeout: -1});
const [platform, driver, a, b] = await Promise.all([0, 1, 2, 3].map(i => provider.getSigner(i)));

const {abi, bytecode} = await compile();
const carpool = await new ContractFactory(abi, bytecode, platform).deploy(platform.address);
const price = parseEther('0.01');
const departure = (await provider.getBlock('latest')).timestamp + 3 * 86400;

const rows = [];
async function measure(action, call) {
    const receipt = await (await call).wait();
    const tx = await provider.getTransaction(receipt.hash);
    rows.push([action, receipt.gasUsed, receipt.gasPrice, receipt.gasUsed * receipt.gasPrice, tx.value]);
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
for (const [action, gas, gasPrice, fee, value] of rows)
    console.log('| `' + action + '` | ' + gas + ' | ' + formatUnits(gasPrice, 'gwei') + ' gwei | ' + formatEther(fee) + ' | ' + formatEther(value) + ' |');

const blockBefore = await provider.getBlockNumber();
const trip = await carpool.trips(1);
const callGas = await provider.estimateGas({to: await carpool.getAddress(), data: carpool.interface.encodeFunctionData('trips', [1])});
console.log('\neth_call trips(1): ' + trip.route + ', uzimta ' + trip.taken + '/' + trip.seats
    + '; blokas ' + blockBefore + ' -> ' + await provider.getBlockNumber() + ', estimateGas ' + callGas);
