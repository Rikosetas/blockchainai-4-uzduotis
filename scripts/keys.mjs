import {HDNodeWallet} from 'ethers';
import {people} from './deploy.mjs';

const mnemonic = 'test test test test test test test test test test test junk';
people.forEach((name, i) => {
    const w = HDNodeWallet.fromPhrase(mnemonic, undefined, "m/44'/60'/0'/0/" + i);
    console.log(name.padEnd(12) + w.address + '  ' + w.privateKey);
});
