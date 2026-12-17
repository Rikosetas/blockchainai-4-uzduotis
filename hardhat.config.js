export default {
    solidity: '0.8.30',
    networks: {
        node: {
            type: 'edr-simulated',
            chainType: 'l1',
            chainId: 31337,
            hardfork: 'shanghai',
            accounts: {
                mnemonic: 'test test test test test test test test test test test junk',
                count: 10,
                accountsBalance: 1000n * 10n ** 18n
            }
        }
    }
};
