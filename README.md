# Carpool: pavezejimas, kai pinigus laiko sutartis

4-oji praktine uzduotis (VU, Bloku grandiniu technologijos). Darbas individualus, modelis savas.

## Sprendziama problema

Vairuotojas vaziuoja is Vilniaus i Kauna ir turi tris laisvas vietas. Keleiviai nori vietos
rezervuoti is anksto, bet nenori moketi zmogui, kuris gali neatvaziuoti. Vairuotojas nenori
laikyti vietos zmogui, kuris paskutine minute persigalvos. Sutartis `Carpool.sol` paima keleivio
pinigus rezervuojant ir paleidzia juos tik tada, kai aisku, kas ivyko.

Viena sutartis aptarnauja daug kelioniu; kiekvienoje keli keleiviai, kiekvienas su savo vieta.

## Dalyviai ir ju teises

Vairuotojas: paskelbti kelione, ja atsaukti iki isvykimo, po 24 h pasiimti nepatvirtintu vietu kaina.

Keleivis: rezervuoti viena vieta kelioneje, jos atsisakyti iki isvykimo, po isvykimo patvirtinti
arba skustis.

Platforma: tik isspresti skundus. Ji nustatoma diegiant ir pati negali nei vaziuoti, nei rezervuoti.

Bet kas: skaityti keliones ir vietas, atsiimti savo balansa per `withdraw()`.

## Proceso taisykles: laikas nusprendzia, kas leidziama

![Kelione laike](docs/laikas.svg)

Visas modelis remiasi vienu tasku: isvykimo laiku, kuri vairuotojas nurodo skelbdamas kelione.

- Iki 24 h pries isvykima keleivis gali atsisakyti vietos ir atgauna visa kaina.
- Paskutines 24 h atsisakius, puse kainos atitenka vairuotojui: jis jau nebespes rasti kito keleivio.
- Vairuotojas gali atsaukti visa kelione bet kada iki isvykimo; tada kiekvienas keleivis atgauna 100 %.
- Po isvykimo keleivis per 24 h arba patvirtina kelione (`confirmRide`), arba pranesa apie
  problema (`reportProblem`).
- Jei keleivis per 24 h nieko nedaro, vairuotojas pasiima kaina (`claimPayment`). Taip
  apmokamas ir neatvykes keleivis: vieta buvo laikoma jam.
- Skunda isnagrineja platforma (`resolve`): grazina pinigus keleiviui arba atiduoda vairuotojui.

### Vietos busenos

![Vietos busenos](docs/busenos.svg)

Kiekviena keleivio vieta turi savo busena. `Booked` yra vienintele busena, is kurios galima kazka
daryti; `Paid`, `Cancelled` ir `Refunded` yra galutines, todel ta pati vieta negali buti apmoketa
ar grazinta du kartus. Tas pats adresas toje pacioje kelioneje rezervuoja tik viena karta.

## Pagrindiniai scenarijai

| Scenarijus | Eiga | Rezultatas |
|---|---|---|
| Sekminga kelione | `book` -> isvykimas -> `confirmRide` -> `withdraw` | vairuotojas gauna kaina |
| Ankstyvas atsisakymas | `book` -> `cancelSeat` daugiau nei 24 h iki isvykimo | keleivis atgauna 100 % |
| Velyvas atsisakymas | `book` -> `cancelSeat` paskutines 24 h | po 50 % keleiviui ir vairuotojui |
| Vairuotojas atsaukia | `book` -> `cancelTrip` iki isvykimo | visi keleiviai atgauna 100 % |
| Keleivis tyli arba neatvyko | `book` -> isvykimas -> 24 h -> `claimPayment` | vairuotojas gauna kaina |
| Skundas | `book` -> isvykimas -> `reportProblem` -> `resolve` | platforma grazina keleiviui arba sumoka vairuotojui |

### Seku diagrama: sekminga kelione

![Seku diagrama](docs/seka.svg)

1. Vairuotojas paskelbia kelione: marsrutas, isvykimo laikas, vietos kaina, vietu skaicius (1-8).
2. Keleivis rezervuoja ir sumoka tiksliai vietos kaina. ETH lieka sutartyje.
3. Po isvykimo keleivis patvirtina. Sutartis ETH dar nesiuncia, tik priskiria vairuotojo balansui.
4. Vairuotojas atsiima balansa, kada nori.

Pinigai visada siunciami tik per `withdraw()`. Taip niekas negali sustabdyti proceso, atsisakydamas
priimti ETH, o balansas pries issiunciant nunulinamas, todel antras `withdraw()` nieko nebeduoda.

## Ka sutartis uztikrina

- Kiekviena funkcija tikrina, kas ja kviecia: `Only driver`, `Only platform`, `No active booking`.
- Kiekviena funkcija tikrina laika pagal isvykima: `Trip already departed`, `Trip has not departed`,
  `Passenger can still respond`, `Review period is over`.
- Rezervacija priima tik tiksliai vietos kaina ir tik kai yra laisvu vietu.
- Atmestas veiksmas nieko nepakeicia: Solidity atsaukia visa transakcija.
- ETH sutartyje visada lygus balansu sumai plius dar neissprestu vietu kainoms. Tai tikrina testai.
- Kiekvienas pokytis palieka ivyki: `TripCreated`, `SeatBooked`, `SeatCancelled`, `TripCancelled`,
  `SeatRefunded` (kiekvienam keleiviui atsaukus kelione), `RidePaid`, `ProblemReported`,
  `ProblemResolved`, `Withdrawn`.
- Atsisakes keleivis isimamas is keleiviu saraso, todel sarase niekada nebuna daugiau adresu nei
  vietu ir `cancelTrip` ciklas visada trumpas (iki 8).

## Prielaidos ir apribojimai

- Ji nezino, ar automobilis tikrai atvaziavo. Ji remiasi keleivio patvirtinimu, laiku ir platforma.
- Nesazininga platforma gali neteisingai isspresti skunda, o neveikianti platforma palieka skunda
  neisspresta. Tai yra pasitikejimo platforma prielaida.
- Keleivis, kuris neatvyko, bet vis tiek pasiskunde, perkelia sprendima platformai: sutartis negali
  atskirti, kuris is ju sako tiesa.
- Laikas imamas is `block.timestamp`; kelios sekundes paklaidos valandu eiles terminams nesvarbios.
- Skundas neturi termino platformai. Automatinis sprendimas po termino buvo svarstytas (DI perziura,
  2 pastaba) ir atmestas: grazinimas pagal nutylejima skatintu skustis be pagrindo, o dalijimas
  pusiau nubaustu ta, kuris sako tiesa.
- Rezervacija iki 24 h pries isvykima nieko nekainuoja, todel galima laikyti vietas ir anksti jas
  atleisti. Rezervacijos mokestis (3 pastaba) atmestas: jis apsunkintu modeli, o vairuotojas vis
  tiek turi dar visa para naujiems keleiviams.

## Kuo tai skiriasi nuo bazinio prekybos modelio

Prekyboje vienas pirkejas moka vienam pardavejui uz viena preke. Cia viename procese keli
keleiviai su atskiromis vietomis, o taisykles priklauso nuo laiko iki ir po isvykimo.

| Taisykle | Bazinis prekybos modelis | Carpool |
|---|---|---|
| Keli dalyviai viename procese | 1 pirkejas, 1 preke | kelioneje 1-8 vietos, kiekvienas keleivis turi atskira vieta su savo busena (`book`, `seat`, `getPassengers`) |
| Daug procesu vienoje sutartyje | vienas uzsakymas | daug kelioniu (`createTrip`, `tripCount`) |
| Atsisakymas priklauso nuo laiko | atsaukti galima iki patvirtinimo | daugiau nei 24 h iki isvykimo grazinama 100 %, veliau 50 % atitenka vairuotojui (`cancelSeat`, `FREE_CANCEL`, `LATE_FEE`) |
| Vairuotojo atsaukimas | nera | `cancelTrip` grazina visiems keleiviams, kiekvienam ivykis `SeatRefunded` |
| Patvirtinimas po ivykio | pirkejas patvirtina gavima | keleivis patvirtina per 24 h po isvykimo (`confirmRide`, `REVIEW`) |
| Tylus ar neatvykes keleivis | nera | po 24 h vairuotojas pasiima kaina (`claimPayment`), nes vieta buvo laikoma jam |
| Gincai | nera | `reportProblem` uzsaldo tik to keleivio pinigus, platforma sprendzia `resolve` (grazinti arba sumoketi vairuotojui) |
| Treciasis vaidmuo | kurjeris | platforma: tik sprendzia gincus, pati negali nei vaziuoti, nei rezervuoti |
| Ismokejimas | - | visi pinigai tik per `withdraw` (pull payment) |

Kiekviena taisykle pasiekiama per DApp: atsisakymo mygtukas is anksto rodo grazinama suma, o laiko
mygtukai "+1 h", "+1 d", "+2 d" leidzia parodyti, kaip taisykles keiciasi. Testuose jas tikrina
grupes "atsaukimai" (100 %, 50 %, lygiai 24 h riba) ir "po isvykimo" (tylus keleivis, abu platformos
sprendimai), o `review.test.mjs` tikrina, kad nelyginio wei kainos dalys sudeda visa kaina.
Atmestu alternatyvu (automatinis ginco sprendimas, rezervacijos mokestis) priezastys pateiktos
skyriuje "Prielaidos ir apribojimai".

## Sasaja

Bilieto stiliaus puslapis (`public/`): `index.html`, `style.css` ir `app.js`, be karkaso.
Kiekviena kelione yra bilietas: kaireje marsrutas, laikas, vietu kvadrateliai ir keleiviai,
desineje tik tie mygtukai, kuriuos prisijungusi paskyra siuo metu gali paspausti.

![Keleivio vaizdas](docs/ekranai/01-keleivis.jpg)

| Mygtukas | Kas mato | Funkcija |
|---|---|---|
| Rezervuoti uz X ETH | ne vairuotojas ir ne platforma, kol yra vietu ir kelione neisvyko | `book(id)` + kaina |
| Atsisakyti vietos (grazins X ETH) | keleivis iki isvykimo; suma jau rodo, ar bus 50 % mokestis | `cancelSeat(id)` |
| Patvirtinti kelione | keleivis po isvykimo | `confirmRide(id)` |
| Pranesti apie problema | keleivis per 24 h po isvykimo | `reportProblem(id)` |
| Atsaukti kelione | vairuotojas iki isvykimo | `cancelTrip(id)` |
| Pasiimti (prie keleivio) | vairuotojas, praejus 24 h po isvykimo | `claimPayment(id, keleivis)` |
| Grazinti / Vairuotojui | platforma, kai keleivis pasiskunde | `resolve(id, keleivis, true/false)` |
| Atsiimti | bet kas | `withdraw()` |
| Paskelbti | bet kas, isskyrus platforma | `createTrip(...)` |
| Keliones, vietos, balansas | visi, ir neprisijunge | `trips`, `getPassengers`, `seat`, `balance` (tik `eth_call`) |

Paslepti mygtukai nera apsauga. Pazymejus "Rodyti ir neleidziamus mygtukus", sasaja rodo visus
(neleidziami - su punktyriniu remeliu), o sutartis juos atmeta:

![Neleistinas veiksmas](docs/ekranai/02-neleistinas-veiksmas.jpg)

Transakcijos eiga matoma busenos eiluteje: "Patvirtink pinigineje" -> "Issiusta 0x..., laukiama
bloko" -> "patvirtinta bloke N (gas G)". Atmetus pinigineje: "Atmesta pinigineje. Transakcija
neissiusta." Pinigine kitame tinkle: "Pinigine yra tinkle N. Perjunk i Hardhat 31337". Pakeitus
paskyra MetaMask, puslapis persijungia pats; nauji blokai (kito dalyvio veiksmas) atnaujina vaizda.

Telefone bilietas sulankstomas: mygtukai po keleiviu sarasu.

![Vairuotojas telefone](docs/ekranai/03-vairuotojas-telefone.jpg)

`+1 h`, `+1 d`, `+2 d` pastumia vietines grandines laika (`evm_increaseTime`), kad butu galima
parodyti 24 h taisykles. Tai Hardhat funkcija, ne sutarties.

## Paleidimas

| | |
|---|---|
| Node.js | 22.24.0 (Hardhat 3.21.2 reikia >= 22.13) |
| Priklausomybes | Hardhat 3.21.2, ethers 6.15.0, solc 0.8.30 (`package-lock.json`) |
| Tinklas | Hardhat, RPC `http://127.0.0.1:8545`, chain ID 31337 (`0x7a69`) |
| Svetaine | `http://127.0.0.1:5173` |

```
npm install        viena karta
npm test           sutarties testai, mazgo nereikia
npm run local      mazgas + kompiliavimas + diegimas + svetaine; Ctrl+C sustabdo
```

Kiekvienas `npm run local` paleidzia tuscia grandine, todel demonstracija visada prasideda nuo
pradines busenos. Rankiniu budu: `npm run node`, tada kitame lange `npm run deploy` ir `npm run web`.

Kaip sasaja randa sutarti: `scripts/compile.mjs` iraso ABI i `public/Carpool.json`, o
`scripts/deploy.mjs` iraso adresa ir paskyru vardus i `public/deployment.json`. `app.js` abu
failus nuskaito paleidziant.

Paskyros: viesos Hardhat paskyros 0 Platforma, 1 Vairuotojas, 2 Keleivis A, 3 Keleivis B,
4 Pasalinis. Be MetaMask jas galima pasirinkti mygtukais "Testine paskyra"; kiekviena transakcija
tada patvirtinama dialogu.

MetaMask:

1. Paspausti "MetaMask" - puslapis pats pasiulys prideti ir perjungti tinkla Hardhat 31337.
2. Importuoti paskyra privaciu raktu: `npm run keys` atspausdina penkiu vaidmenu raktus (viesi
   Hardhat raktai is mnemonikos `test test ... junk`). Realiu lesu jais nelaikyti.
3. Po kiekvieno naujo `npm run local` MetaMask: Settings -> Advanced -> Clear activity tab data,
   kad pinigine nenaudotu senu nonce.

## Testai

`npm test` paleidzia Hardhat tinkla tame paciame procese; kiekvienas testas pradeda nuo tos pacios
busenos (`evm_snapshot`). Laikas valdomas `evm_setNextBlockTimestamp`, todel ribos tikrinamos tiksliai.

| Grupe | Ka tikrina |
|---|---|
| pagrindine eiga | du keleiviai, patvirtinimas, vairuotojo `withdraw` tiksliai 2 x kaina |
| atsaukimai | anksti 100 %, paskutines 24 h 50 %, lygiai 24 h dar nemokamai, vairuotojo atsaukimas visiems |
| po isvykimo | vairuotojas tik po 24 h, abu platformos sprendimai, skundas po 24 h atmetamas |
| teises | svetimas `cancelTrip`, `claimPayment`, `resolve`; vairuotojas ir platforma nerezervuoja; svetima vieta |
| duomenys, laikas, pakartojimai | blogi keliones duomenys, netiksli suma, nera vietu, veiksmai per anksti / per velai, antras patvirtinimas, antras `withdraw` |
| busena ir pinigai | atmestas veiksmas nekeicia busenos; po kiekvieno scenarijaus ETH sutartyje = balansai + neissprestos vietos |

Rezultatas v0.2: `tests 18, pass 18, fail 0`.

v0.3 prideda `tests/review.test.mjs` (9 testai): DI perziuros radiniu patikra, ivykiu argumentai,
pakartotiniai `cancelSeat`, `cancelTrip`, `reportProblem`, `resolve`, tikslios ribos (patvirtinti
lygiai isvykimo metu, skustis lygiai +24 h), nelyginio wei kaina, marsruto ilgis baitais, keleivio
`withdraw`. Rezultatas v0.3: `tests 27, pass 27, fail 0`.

Rankiniu budu per sasaja (testinemis paskyromis) patikrinta: dvi rezervacijos, pasalinio
"Atsaukti kelione" -> `Only driver`, atmetimas pinigines dialoge, atsisakymas 30 h ir 6 h iki
isvykimo (0.01 ir 0.005 ETH), patvirtinimas ir vairuotojo `withdraw`, nauja kelione, skundas ir
platformos grazinimas, isdestymas 1100 ir 375 tasku plociu. MetaMask eiga tikrinama pries gynima
pagal instrukcija auksciau.

## Gas

`npm run gas` (`scripts/gas.mjs`): vietinis Hardhat 3.21.2, chain 31337, hardfork `shanghai`, dabartinis `main` kodas (v0.3 su perrasytu sutarties formatavimu).
Scenarijus: kelione, du keleiviai, antrasis anksti atsisako, pirmasis po isvykimo patvirtina,
vairuotojas atsiima. Skaiciai is kvitu (`gasUsed`, `effectiveGasPrice`), ne is gas limito.

| Veiksmas | gasUsed | effectiveGasPrice | Mokestis, ETH | value, ETH |
|---|---:|---:|---:|---:|
| `createTrip` | 162284 | 0.983777263 gwei | 0.000159651309348692 | 0.0 |
| `book (1-as keleivis)` | 103262 | 0.861470319 gwei | 0.000088957148080578 | 0.01 |
| `book (2-as keleivis)` | 86162 | 0.754157185 gwei | 0.00006497969137397 | 0.01 |
| `cancelSeat (anksti)` | 76814 | 0.660158286 gwei | 0.000050709398580804 | 0.0 |
| `confirmRide` | 58413 | 0.57784979 gwei | 0.00003375393978327 | 0.0 |
| `withdraw (vairuotojas)` | 30391 | 0.505759208 gwei | 0.000015370528090328 | 0.0 |

- `createTrip` brangiausias: saugomas marsruto tekstas ir nauja kelione (keli tusti lizdai tampa
  netusti, kiekvienas po 20 000 gas).
- Antras `book` pigesnis lygiai 17 100 gas: `taken` keiciasi 1 -> 2, o ne 0 -> 1 (2 900 vietoj 20 000).
- `cancelSeat` brangesnis nei v0.2 (67 576): papildomai keleivis isimamas is saraso.
- `withdraw` pigiausias: vienas balansas nunulinamas (uz lizdo isvalyma dalis gas grazinama) ir
  issiunciamas ETH.
- `effectiveGasPrice` kiekviename bloke mazeja: vietiniai blokai beveik tusti, o EIP-1559 bazinis
  mokestis tada kas bloka mazeja iki 12,5 %.

Mokestis ir pervedama suma yra skirtingi dalykai. `book`: `value` 0.01 ETH nukeliauja i sutarti,
o 103 262 gas x 0.861470319 gwei = 0.000088957148080578 ETH sumokama tinklui. `withdraw` turi
`value` 0: ETH vairuotojui pervedamas sutarties viduje.

`eth_call`: `trips(1)` nuskaitomas mazge (kodas ivykdomas, `estimateGas` rodo 34 683 gas), bet bloko
numeris nepasikeicia (7 -> 7): transakcijos nera, niekas jos nepasiraso, ir uz ja nemokama.

## v0.3: DI perziura

Atskiras DI recenzentas (Claude Code, svarus kontekstas) perziurejo v0.2. Is 10 pastabu priimtos
8, atmestos 2 (zr. "Ko sutartis neuztikrina").

Svarbiausia: v0.2 atsisake keleiviai likdavo `passengers` sarase. Kas nors galejo daug kartu
rezervuoti ir anksti atsisakyti (pinigai grizta visi), kol `cancelTrip` ciklas tampa per brangus
ivykdyti. Testas "1: atsisake keleiviai isimami is saraso" su v0.2 sutartimi nukrenta (sarase lieka
8 adresai), su v0.3 praeina.

| Tie patys testai, tos pacios pradines salygos | v0.2 sutartis | v0.3 sutartis |
|---|---|---|
| `tests/carpool.test.mjs` (18) | 18 / 18 | 18 / 18 |
| `tests/review.test.mjs` (9) | 7 / 9: nukrenta 1 ir 4 pastabu testai | 9 / 9 |
| `cancelSeat` gasUsed | 67 576 | 77 059 |

Pagerejo: uzdarytas `cancelTrip` uzblokavimas, atsaukus kelione matyti kiekvieno keleivio grazinimas,
sasaja tikrina formos duomenis pries pinigine, neleidzia antros transakcijos kol vyksta pirma,
24 h riba skaiciuoja pagal kita bloka, MetaMask atjungimas nebeiskelia naujo prisijungimo lango.
Pablogejo: `cancelSeat` brangesnis 9 483 gas. Nepasikeite: kiti veiksmai ir ju gas.
