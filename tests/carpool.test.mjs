import {describe, it, before, beforeEach, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {network} from 'hardhat';
import {BrowserProvider, ContractFactory, parseEther} from 'ethers';
import {compile} from '../scripts/compile.mjs';

const PRICE = parseEther('0.01');
const HOUR = 3600;
const DAY = 24 * HOUR;
const Seat = {None: 0n, Booked: 1n, Cancelled: 2n, Paid: 3n, Refunded: 4n, Disputed: 5n};

describe('Carpool', () => {
    let rpc, provider, carpool, platform, driver, a, b, stranger, departure, snap;

    before(async () => {
        const connection = await network.connect('node');
        rpc = (method, params = []) => connection.provider.request({method, params});
        provider = new BrowserProvider(connection.provider, undefined, {cacheTimeout: -1});

        platform = await provider.getSigner(0);
        driver = await provider.getSigner(1);
        a = await provider.getSigner(2);
        b = await provider.getSigner(3);
        stranger = await provider.getSigner(4);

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
    const book = signer => send(as(signer).book(1, {value: PRICE}));
    const at = time => rpc('evm_setNextBlockTimestamp', [time]);
    const seatOf = signer => carpool.seat(1, signer.address);

    async function assertFundsMatch() {
        const people = [driver, a, b, stranger];
        let owed = 0n;

        for (const p of people) {
            owed += await carpool.balance(p.address);

            const s = await seatOf(p);
            if (s === Seat.Booked || s === Seat.Disputed)
                owed += PRICE;
        }

        assert.equal(await provider.getBalance(await carpool.getAddress()), owed);
    }

    describe('pagrindine eiga', () => {
        it('rezervacija, kelione, patvirtinimas ir atsiemimas', async () => {
            await book(a);
            await book(b);
            assert.equal((await carpool.trips(1)).taken, 2n);
            assert.deepEqual([...await carpool.getPassengers(1)], [a.address, b.address]);

            await at(departure + HOUR);
            await send(as(a).confirmRide(1));
            await send(as(b).confirmRide(1));
            assert.equal(await carpool.balance(driver.address), 2n * PRICE);

            const before = await provider.getBalance(driver.address);
            const receipt = await send(as(driver).withdraw());
            const after = await provider.getBalance(driver.address);
            assert.equal(after - before + receipt.gasUsed * receipt.gasPrice, 2n * PRICE);
            await assertFundsMatch();
        });
    });

    describe('atsaukimai', () => {
        it('anksti atsaukta vieta grazinama visa ir atlaisvinama', async () => {
            await book(a);
            await send(as(a).cancelSeat(1));
            assert.equal(await seatOf(a), Seat.Cancelled);
            assert.equal(await carpool.balance(a.address), PRICE);
            assert.equal((await carpool.trips(1)).taken, 0n);
            await assertFundsMatch();
        });

        it('likus maziau nei 24 h puse kainos atitenka vairuotojui', async () => {
            await book(a);
            await at(departure - DAY + 1);
            await send(as(a).cancelSeat(1));
            assert.equal(await carpool.balance(a.address), PRICE / 2n);
            assert.equal(await carpool.balance(driver.address), PRICE / 2n);
            await assertFundsMatch();
        });

        it('lygiai 24 h iki isvykimo atsaukti dar nemokamai', async () => {
            await book(a);
            await at(departure - DAY);
            await send(as(a).cancelSeat(1));
            assert.equal(await carpool.balance(a.address), PRICE);
        });

        it('vairuotojui atsaukus kelione visi keleiviai atgauna visa kaina', async () => {
            await book(a);
            await book(b);
            await send(as(b).cancelSeat(1));
            await send(as(driver).cancelTrip(1));

            assert.equal(await seatOf(a), Seat.Refunded);
            assert.equal(await seatOf(b), Seat.Cancelled);
            assert.equal(await carpool.balance(a.address), PRICE);
            assert.equal(await carpool.balance(b.address), PRICE);
            await assert.rejects(book(stranger), /Trip cancelled/);
            await assertFundsMatch();
        });
    });

    describe('po isvykimo', () => {
        it('keleivis tyli: vairuotojas pasiima kaina tik po 24 h', async () => {
            await book(a);
            await at(departure + DAY);
            await assert.rejects(send(as(driver).claimPayment(1, a.address)), /Passenger can still respond/);

            await at(departure + DAY + 1);
            await send(as(driver).claimPayment(1, a.address));
            assert.equal(await seatOf(a), Seat.Paid);
            assert.equal(await carpool.balance(driver.address), PRICE);
        });

        it('problema: platforma grazina pinigus keleiviui', async () => {
            await book(a);
            await at(departure + HOUR);
            await send(as(a).reportProblem(1));
            await assert.rejects(send(as(driver).claimPayment(1, a.address)), /No active booking/);

            await send(as(platform).resolve(1, a.address, true));
            assert.equal(await seatOf(a), Seat.Refunded);
            assert.equal(await carpool.balance(a.address), PRICE);
            await assertFundsMatch();
        });

        it('problema: platforma sumoka vairuotojui', async () => {
            await book(a);
            await at(departure + HOUR);
            await send(as(a).reportProblem(1));
            await send(as(platform).resolve(1, a.address, false));
            assert.equal(await carpool.balance(driver.address), PRICE);
            assert.equal(await carpool.balance(a.address), 0n);
        });

        it('pasibaigus 24 h skustis nebegalima', async () => {
            await book(a);
            await at(departure + DAY + 1);
            await assert.rejects(send(as(a).reportProblem(1)), /Review period is over/);
        });
    });

    describe('teises', () => {
        it('svetimi adresai negali atlikti vairuotojo ir platformos veiksmu', async () => {
            await book(a);
            await assert.rejects(send(as(stranger).cancelTrip(1)), /Only driver/);
            await assert.rejects(send(as(a).cancelTrip(1)), /Only driver/);

            await at(departure + DAY + 1);
            await assert.rejects(send(as(stranger).claimPayment(1, a.address)), /Only driver/);
            await assert.rejects(send(as(a).claimPayment(1, a.address)), /Only driver/);
        });

        it('tik platforma sprendzia problema', async () => {
            await book(a);
            await at(departure + HOUR);
            await send(as(a).reportProblem(1));
            await assert.rejects(send(as(driver).resolve(1, a.address, false)), /Only platform/);
            await assert.rejects(send(as(a).resolve(1, a.address, true)), /Only platform/);
        });

        it('vairuotojas ir platforma negali rezervuoti, platforma negali vaziuoti', async () => {
            await assert.rejects(book(driver), /Driver and platform cannot book/);
            await assert.rejects(book(platform), /Driver and platform cannot book/);
            await assert.rejects(send(as(platform).createTrip('X', departure, PRICE, 1)), /Platform cannot drive/);
        });

        it('keleivis negali valdyti svetimos vietos', async () => {
            await book(a);
            await assert.rejects(send(as(b).cancelSeat(1)), /No active booking/);
            await at(departure + HOUR);
            await assert.rejects(send(as(b).confirmRide(1)), /No active booking/);
            assert.equal(await seatOf(a), Seat.Booked);
        });
    });

    describe('netinkami duomenys, tvarka ir pakartojimai', () => {
        it('netinkami keliones duomenys atmetami', async () => {
            const now = (await provider.getBlock('latest')).timestamp;
            await assert.rejects(send(as(driver).createTrip('', departure, PRICE, 1)), /Route must be 1-64 bytes/);
            await assert.rejects(send(as(driver).createTrip('X', now, PRICE, 1)), /Departure must be in the future/);
            await assert.rejects(send(as(driver).createTrip('X', departure, 0, 1)), /Zero price/);
            await assert.rejects(send(as(driver).createTrip('X', departure, PRICE, 0)), /Seats must be 1-8/);
            await assert.rejects(send(as(driver).createTrip('X', departure, PRICE, 9)), /Seats must be 1-8/);
            assert.equal(await carpool.tripCount(), 1n);
        });

        it('rezervacija: tiksli suma, laisvos vietos, nezinoma kelione', async () => {
            await assert.rejects(send(as(a).book(1, {value: PRICE - 1n})), /Pay exactly the seat price/);
            await assert.rejects(send(as(a).book(2, {value: PRICE})), /Unknown trip/);
            await send(as(driver).createTrip('Kaunas - Klaipeda', departure, PRICE, 1));
            await send(as(a).book(2, {value: PRICE}));
            await assert.rejects(send(as(b).book(2, {value: PRICE})), /No free seats/);
        });

        it('veiksmai netinkamu laiku atmetami', async () => {
            await book(a);
            await assert.rejects(send(as(a).confirmRide(1)), /Trip has not departed/);
            await assert.rejects(send(as(a).reportProblem(1)), /Trip has not departed/);

            await at(departure);
            await assert.rejects(send(as(a).cancelSeat(1)), /Trip already departed/);
            await assert.rejects(send(as(driver).cancelTrip(1)), /Trip already departed/);
            await assert.rejects(book(b), /Trip already departed/);
        });

        it('pakartotiniai veiksmai: ta pati vieta neapmokama ir negrazinama du kartus', async () => {
            await book(a);
            await assert.rejects(book(a), /Already booked once/);
            await at(departure + HOUR);
            await send(as(a).confirmRide(1));

            await assert.rejects(send(as(a).confirmRide(1)), /No active booking/);
            await assert.rejects(send(as(a).reportProblem(1)), /No active booking/);
            await at(departure + DAY + 1);
            await assert.rejects(send(as(driver).claimPayment(1, a.address)), /No active booking/);
            assert.equal(await carpool.balance(driver.address), PRICE);

            await send(as(driver).withdraw());
            await assert.rejects(send(as(driver).withdraw()), /Nothing to withdraw/);
            await assertFundsMatch();
        });

        it('atmestas veiksmas nekeicia busenos', async () => {
            const snapshot = async () => String([await carpool.trips(1), await seatOf(a), await carpool.balance(driver.address)]);

            await book(a);
            const before = await snapshot();

            await assert.rejects(send(as(stranger).cancelTrip(1)), /Only driver/);
            await assert.rejects(send(as(a).confirmRide(1)), /Trip has not departed/);

            assert.equal(await snapshot(), before);
        });
    });
});
