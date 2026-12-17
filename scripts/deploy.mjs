import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {JsonRpcProvider, ContractFactory, parseEther} from 'ethers';
import {compile, root} from './compile.mjs';

export const people = ['Platforma', 'Vairuotojas', 'Keleivis A', 'Keleivis B', 'Pasalinis'];

export async function deploy() {
    const {abi, bytecode} = await compile();
    const provider = new JsonRpcProvider('http://127.0.0.1:8545');
    const platform = await provider.getSigner(0);
    const driver = await provider.getSigner(1);

    const carpool = await new ContractFactory(abi, bytecode, platform).deploy(await platform.getAddress());
    await carpool.waitForDeployment();

    const now = (await provider.getBlock('latest')).timestamp;
    const tx = await carpool.connect(driver).createTrip('Vilnius - Kaunas', now + 3 * 86400, parseEther('0.01'), 3);
    await tx.wait();

    const accounts = [];
    for (let i = 0; i < people.length; i++) {
        const signer = await provider.getSigner(i);
        accounts.push({name: people[i], address: await signer.getAddress()});
    }

    const config = {
        chainId: 31337,
        chainName: 'Hardhat 31337',
        rpcUrl: 'http://127.0.0.1:8545',
        explorer: '',
        address: await carpool.getAddress(),
        accounts
    };

    await fs.writeFile(path.join(root, 'public/deployment.json'), JSON.stringify(config, null, 1));

    console.log('Carpool deployed at ' + config.address);
    provider.destroy();
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    await deploy();
