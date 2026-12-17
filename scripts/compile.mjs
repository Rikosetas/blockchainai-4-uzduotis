import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import solc from 'solc';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function compile() {
    const source = await fs.readFile(path.join(root, 'contracts/Carpool.sol'), 'utf8');

    const input = {
        language: 'Solidity',
        sources: {'Carpool.sol': {content: source}},
        settings: {
            evmVersion: 'shanghai',
            outputSelection: {'*': {'*': ['abi', 'evm.bytecode.object']}}
        }
    };

    const output = JSON.parse(solc.compile(JSON.stringify(input)));
    const errors = (output.errors ?? []).filter(e => e.severity === 'error');

    if (errors.length)
        throw Error(errors.map(e => e.formattedMessage).join('\n'));

    const c = output.contracts['Carpool.sol'].Carpool;
    const artifact = {abi: c.abi, bytecode: '0x' + c.evm.bytecode.object};

    await fs.mkdir(path.join(root, 'public/vendor'), {recursive: true});
    await fs.writeFile(path.join(root, 'public/Carpool.json'), JSON.stringify({abi: c.abi}, null, 1));
    await fs.copyFile(
        path.join(root, 'node_modules/ethers/dist/ethers.umd.min.js'),
        path.join(root, 'public/vendor/ethers.umd.min.js')
    );

    return artifact;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await compile();
    console.log('Compiled Carpool with solc ' + solc.version());
}
