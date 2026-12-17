import {describe, it, before, beforeEach, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {network} from 'hardhat';
import {BrowserProvider, ContractFactory, parseEther} from 'ethers';
import {compile} from '../scripts/compile.mjs';

const PRICE = parseEther('0.01');
const DAY = 24 * 3600;

describe('Carpool v0.3 perziuros testai', () => {
    let rpc, provider, carpool, platform, driver, a, b, others, departure, snap;

    before(async () => {
        const connection = await network.connect('node');
        rpc = (method, params = []) => connection.provider.request({method, params});
        provider = new BrowserProvider(connection.provider, undefined, {cacheTimeout: -1});

        const signers = [];
        for (let i = 0; i < 10; i++)
            signers.push(await provider.getSigner(i));

        [platform, driver, a, b] = signers;
        others = signers.slice(2);

        const {abi, bytecode} = await compile();
        carpool = await new ContractFactory(abi, bytecode, platform).deploy(platform.address);
        departure = (await provider.getBlock('latest')).timestamp + 3 * DAY;
        await (await carpool.connect(driver).createTrip('Vilnius - Kaunas', departure, PRICE, 3)).wait();
    });

    beforeEach(async () => {
        snap = await rpc('evm_snapshot');
    });

    afterEach(async () => {
        await rpc('evm_revert', [snap]);
    });

    const as = signer => carpool.connect(signer);
    const send = async tx => (await tx).wait();
    const at = time => rpc('evm_setNextBlockTimestamp', [time]);
    const events = receipt => receipt.logs.map(l => carpool.interface.parseLog(l)).filter(Boolean);

    async function assertFundsMatch() {
        let owed = 0n;

        for (const p of [driver, ...others]) {
            owed += await carpool.balance(p.address);

            const s = await carpool.seat(1, p.address);
            if (s === 1n || s === 5n)
                owed += PRICE;
        }

        assert.equal(await provider.getBalance(await carpool.getAddress()), owed);
    }

    it('1: atsisake keleiviai isimami is saraso, todel cancelTrip ciklas neauga', async () => {
        for (const p of others) {
            await send(as(p).book(1, {value: PRICE}));
            await send(as(p).cancelSeat(1));
        }
        assert.equal((await carpool.getPassengers(1)).length, 0);

        const receipt = await send(as(driver).cancelTrip(1));
        assert.ok(receipt.gasUsed < 60000n, 'cancelTrip gas ' + receipt.gasUsed);
    });

    it('4: cancelTrip kiekvienam keleiviui palieka SeatRefunded ivyki', async () => {
        await send(as(a).book(1, {value: PRICE}));
        await send(as(b).book(1, {value: PRICE}));
        const refunds = events(await send(as(driver).cancelTrip(1))).filter(e => e.name === 'SeatRefunded');
        assert.deepEqual(refunds.map(e => [e.args.passenger, e.args.amount]), [[a.address, PRICE], [b.address, PRICE]]);
    });

    it('ivykiu argumentai: atsisakymas, mokejimas, sprendimas, atsiemimas', async () => {
        await send(as(a).book(1, {value: PRICE}));
        await send(as(b).book(1, {value: PRICE}));
        await at(departure - 3600);
        let [e] = events(await send(as(b).cancelSeat(1)));
        assert.deepEqual([e.name, e.args.refund, e.args.fee], ['SeatCancelled', PRICE / 2n, PRICE / 2n]);

        await at(departure + DAY + 1);
        [e] = events(await send(as(driver).claimPayment(1, a.address)));
        assert.deepEqual([e.name, e.args.passenger, e.args.byDriverClaim], ['RidePaid', a.address, true]);

        [e] = events(await send(as(driver).withdraw()));
        assert.deepEqual([e.name, e.args.amount], ['Withdrawn', PRICE + PRICE / 2n]);
    });

    it('pakartotiniai veiksmai atmetami', async () => {
        await send(as(a).book(1, {value: PRICE}));
        await send(as(a).cancelSeat(1));
        await assert.rejects(send(as(a).cancelSeat(1)), /No active booking/);
        await assert.rejects(send(as(a).book(1, {value: PRICE})), /Already booked once/);

        await send(as(b).book(1, {value: PRICE}));
        await send(as(driver).cancelTrip(1));
        await assert.rejects(send(as(driver).cancelTrip(1)), /Trip cancelled/);
        await assertFundsMatch();
    });

    it('skundas ir sprendimas tik viena karta; sumokejus vairuotojui pinigai sutampa', async () => {
        await send(as(a).book(1, {value: PRICE}));
        await at(departure + 3600);
        await send(as(a).reportProblem(1));
        await assert.rejects(send(as(a).reportProblem(1)), /No active booking/);
        const [e] = events(await send(as(platform).resolve(1, a.address, false)));
        assert.deepEqual([e.name, e.args.refunded], ['ProblemResolved', false]);
        await assert.rejects(send(as(platform).resolve(1, a.address, true)), /No open problem/);
        await assertFundsMatch();
    });

    it('tikslios ribos: patvirtinti lygiai isvykimo metu, skustis lygiai +24 h', async () => {
        await send(as(a).book(1, {value: PRICE}));
        await send(as(b).book(1, {value: PRICE}));
        await at(departure);
        await send(as(a).confirmRide(1));
        await at(departure + DAY);
        await send(as(b).reportProblem(1));
        assert.equal(await carpool.seat(1, b.address), 5n);
    });

    it('nelyginis wei: velyvo atsisakymo dalys sudeda visa kaina', async () => {
        const odd = PRICE + 1n;
        await send(as(driver).createTrip('Kaunas - Vilnius', departure, odd, 1));
        await send(as(a).book(2, {value: odd}));
        await at(departure - 3600);
        await send(as(a).cancelSeat(2));
        assert.equal((await carpool.balance(a.address)) + (await carpool.balance(driver.address)), odd);
    });

    it('per ilgas marsrutas atmetamas (baitai, ne simboliai)', async () => {
        await assert.rejects(send(as(driver).createTrip('a'.repeat(65), departure, PRICE, 1)), /Route must be 1-64 bytes/);
        await assert.rejects(send(as(driver).createTrip('ą'.repeat(33), departure, PRICE, 1)), /Route must be 1-64 bytes/);
        await send(as(driver).createTrip('ą'.repeat(32), departure, PRICE, 1));
    });

    it('keleivis atsiima grazinta suma', async () => {
        await send(as(a).book(1, {value: PRICE}));
        await send(as(driver).cancelTrip(1));
        const before = await provider.getBalance(a.address);
        const r = await send(as(a).withdraw());
        assert.equal(await provider.getBalance(a.address) - before + r.gasUsed * r.gasPrice, PRICE);
        await assertFundsMatch();
    });
});
