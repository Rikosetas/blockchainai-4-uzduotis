import {HDNodeWallet} from 'ethers';
import {people} from './deploy.mjs';

const mnemonic = 'test test test test test test test test test test test junk';

for (let i = 0; i < people.length; i++) {
    const wallet = HDNodeWallet.fromPhrase(mnemonic, undefined, "m/44'/60'/0'/0/" + i);
    console.log(people[i].padEnd(12) + wallet.address + '  ' + wallet.privateKey);
}
