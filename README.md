# Carpool: pavezejimas, kai pinigus laiko sutartis

4-oji praktine uzduotis (VU, Bloku grandiniu technologijos). Darbas individualus, modelis savas.

Vairuotojas vaziuoja is Vilniaus i Kauna ir turi tris laisvas vietas. Keleiviai nori vietos
rezervuoti is anksto, bet nenori moketi zmogui, kuris gali neatvaziuoti. Vairuotojas nenori
laikyti vietos zmogui, kuris paskutine minute persigalvos. Sutartis `Carpool.sol` paima keleivio
pinigus rezervuojant ir paleidzia juos tik tada, kai aisku, kas ivyko.

Viena sutartis aptarnauja daug kelioniu; kiekvienoje keli keleiviai, kiekvienas su savo vieta.

## Laikas nusprendzia, kas leidziama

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

## Kas ka gali

Vairuotojas: paskelbti kelione, ja atsaukti iki isvykimo, po 24 h pasiimti nepatvirtintu vietu kaina.

Keleivis: rezervuoti viena vieta kelioneje, jos atsisakyti iki isvykimo, po isvykimo patvirtinti
arba skustis.

Platforma: tik isspresti skundus. Ji nustatoma diegiant ir pati negali nei vaziuoti, nei rezervuoti.

Bet kas: skaityti keliones ir vietas, atsiimti savo balansa per `withdraw()`.

## Vietos busenos

![Vietos busenos](docs/busenos.svg)

Kiekviena keleivio vieta turi savo busena. `Booked` yra vienintele busena, is kurios galima kazka
daryti; `Paid`, `Cancelled` ir `Refunded` yra galutines, todel ta pati vieta negali buti apmoketa
ar grazinta du kartus. Tas pats adresas toje pacioje kelioneje rezervuoja tik viena karta.

## Viena kelione nuo pradzios iki galo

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
  `RidePaid`, `ProblemReported`, `ProblemResolved`, `Withdrawn`.

## Ko sutartis neuztikrina

- Ji nezino, ar automobilis tikrai atvaziavo. Ji remiasi keleivio patvirtinimu, laiku ir platforma.
- Nesazininga platforma gali neteisingai isspresti skunda, o neveikianti platforma palieka skunda
  neisspresta. Tai yra pasitikejimo platforma prielaida.
- Keleivis, kuris neatvyko, bet vis tiek pasiskunde, perkelia sprendima platformai: sutartis negali
  atskirti, kuris is ju sako tiesa.
- Laikas imamas is `block.timestamp`; kelios sekundes paklaidos valandu eiles terminams nesvarbios.

## Kuo tai skiriasi nuo bazinio prekybos modelio

Prekyboje vienas pirkejas moka vienam pardavejui uz viena preke. Cia viename procese keli
keleiviai su atskiromis vietomis, o taisykles priklauso nuo laiko iki ir po isvykimo: nemokamas
ir mokamas atsisakymas, vairuotojo atsaukimas grazina visiems, neatvykes keleivis vis tiek moka,
skundas uzsaldo tik vieno keleivio pinigus.

## Paleidimas

```
npm install
npm test           sutarties testai
npm run local      Hardhat mazgas + diegimas + svetaine
```

Diegimas (`scripts/deploy.mjs`) naudoja viesas Hardhat paskyras: 0 Platforma, 1 Vairuotojas,
2 Keleivis A, 3 Keleivis B, 4 Pasalinis. Vairuotojas iskart paskelbia kelione "Vilnius - Kaunas"
po 3 dienu, 3 vietos po 0.01 ETH.
