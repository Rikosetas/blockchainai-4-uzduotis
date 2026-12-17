import fs from 'node:fs/promises';
import path from 'node:path';
import {JsonRpcProvider, Wallet, ContractFactory, isAddress, formatEther} from 'ethers';
import {compile, root} from './compile.mjs';

const rpcUrl = process.env.SEPOLIA_RPC ?? 'https://ethereum-sepolia-rpc.publicnode.com';
const key = process.env.DEPLOYER_KEY;
const platform = process.env.PLATFORM;

if (!key)
    throw Error('Nustatyk DEPLOYER_KEY (testines paskyros privatus raktas).');

if (isAddress(key))
    throw Error('DEPLOYER_KEY yra adresas (42 simboliai), o reikia privataus rakto (0x + 64 simboliai): MetaMask -> Account details -> Show private key.');

if (!/^(0x)?[0-9a-fA-F]{64}$/.test(key))
    throw Error('DEPLOYER_KEY neatrodo kaip privatus raktas: turi buti 64 sesioliktainiai simboliai (su 0x arba be).');

if (!isAddress(platform))
    throw Error('Nustatyk PLATFORM (kitos paskyros adresas).');

const provider = new JsonRpcProvider(rpcUrl);
const deployer = new Wallet(key, provider);

if ((await provider.getNetwork()).chainId !== 11155111n)
    throw Error('RPC ' + rpcUrl + ' nera Sepolia.');

if (platform.toLowerCase() === deployer.address.toLowerCase())
    throw Error('PLATFORM turi buti kitas adresas nei diegejas.');

console.log('Diegejas ' + deployer.address + ', balansas ' + formatEther(await provider.getBalance(deployer.address)) + ' ETH');

const {abi, bytecode} = await compile();
const carpool = await new ContractFactory(abi, bytecode, deployer).deploy(platform);
const receipt = await carpool.deploymentTransaction().wait();

const config = {
    chainId: 11155111,
    chainName: 'Sepolia',
    rpcUrl,
    explorer: 'https://sepolia.etherscan.io',
    address: await carpool.getAddress(),
    deployTx: receipt.hash,
    accounts: [{name: 'Platforma', address: platform}, {name: 'Vairuotojas', address: deployer.address}]
};

await fs.writeFile(path.join(root, 'public/deployment-sepolia.json'), JSON.stringify(config, null, 1));

console.log('Carpool Sepolia tinkle: ' + config.explorer + '/address/' + config.address);
console.log('Diegimo transakcija: ' + config.explorer + '/tx/' + receipt.hash + ' (gas ' + receipt.gasUsed + ')');
