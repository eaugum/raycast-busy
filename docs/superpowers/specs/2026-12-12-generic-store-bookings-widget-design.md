# Busy for Raycast: generisk, Store-klar, med bookinger og widget

Dato: 2026-12-12 · Status: til godkjenning

## Hensikt

Utvidelsen er i dag en port av en personlig Alfred-workflow og forutsetter at Alfred-data og
manuelt innskrevne kontor-IDer finnes. Den skal nå kunne installeres av kollegaer i TRY (og i
praksis hvem som helst som bruker Busy) fra den offentlige Raycast Store, uten Alfred-erfaring.
I tillegg skal den vise hva folk er booket på i dag, og få en widget med egne bookinger.

Hovedjobben er fortsatt: finn en kollega raskt og åpne profilen (tidslinjen) i Busy, i riktig kontor.

## Mål

1. Ingen Alfred-avhengighet. Ny bruker trenger bare å lime inn egen innlogging.
2. Kontorene (workspaces) oppdages automatisk fra Busy.
3. Et valgt standardkontor styrer hvilket kontor man havner i og går tilbake til.
4. Dagens bookinger for alle personer i alle kontorer, hentet i bakgrunnen og vist i søket.
5. En widget i Raycast Root Search med egne bookinger i dag.
6. Publisert i den offentlige Raycast Store, med guide for innlogging.

## Ikke-mål

- Skrive noe til Busy utover å bytte aktivt workspace (som i dag). Ingen timeføring.
- Bookinger for andre dager enn i dag (kan komme senere).
- Lokalisering. Alt UI på engelsk (Raycast-krav).
- Raycast Teams / privat store (finnes ikke konto).

## Anti-mål (feil selv om det «virker»)

- Busy-hemmeligheter (Firebase API-nøkkel e.l.) bakt inn i koden. Hver bruker henter sin egen.
- Søket eller widgeten bytter workspace selv. Bare bakgrunnshentingen og eksplisitte
  åpne-handlinger gjør det.
- Utvidelsen etterlater brukeren i et annet kontor enn standardkontoret etter en bakgrunnshenting.
- Feilmeldinger/krasj for brukere som mangler tilgang til andres planlegger.

## Rammer og fakta fra undersøkelsen

Busy-API (`https://app.busy.no/api/v1`, uoffisielt, brukt av web-appen), autentisert med
Firebase ID-token i `authorization`-headeren, hentet via `securetoken.googleapis.com` med
refresh-token + Firebase API-nøkkel:

- `GET /accounts/me/users` → alle workspaces brukeren er med i:
  `{ userId, workspaceId, workspaceName, userDisplayName, active, isAdmin, ... }[]`.
- `GET /accounts/me?expand=lastActiveUser.workspace.partner` → aktivt workspace
  (`lastActiveUserObject.workspace.id`) og tilgangsflagg som `canViewOthersTimeline`,
  `hasFullPlannerReadAccess`.
- `PATCH /accounts/me { lastActiveUserId }` → bytter aktivt workspace (finnes i koden i dag).
- `GET /workspaces/{id}/users` → brukere (finnes i koden i dag).
- `GET /workspaces/{id}/hourEntries?fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD` → alle timeoppføringer
  (bookinger) i workspacet, med `userId, startTime, stopTime, totalMinutes, projectId,
  projectTaskId, clientId, tagId, description`. Ett kall per kontor, ~0,1–0,2 s.
  Verifisert 2026-12-12: oppføringene er reelle forhåndsbookinger. Alle har `startTime`/`stopTime`
  (UTC), og de opprettes før tidspunktet de gjelder (også uker fram). Men bare et mindretall
  booker: i Riga hadde 6–7 av 52 brukere oppføringer en gitt dag. `toDate` ser ut
  til å være eksklusiv (for én dag: `fromDate=dagen`, `toDate=dagen+1`). Paginering er ikke
  observert, men er ikke bekreftet: bygger må verifisere med en travel dag og håndtere
  eventuell paginering.
- `GET /workspaces/{id}/projects` → prosjektnavn (og klient) for å slå opp `projectId`.
- `GET /planner/{id}?fromDate&toDate&dataType=hours&groupBy=users` → per bruker per dag:
  `capacity`, `totalHours`, `containsAnnualLeave`, `holiday`, `dayStart` (f.eks. `09:00:00`),
  `dayLength` (timer). Brukes for «x av y t» og
  ferie/fravær.
- **Alle workspace-data krever at workspacet er aktivt.** Ikke-aktive workspaces gir 403.
  Derfor må hentingen bytte gjennom kontorene.
- Firebase API-nøkkelen er offentlig (ligger i Busy sin web-app), men skal likevel ikke ligge i
  koden (se anti-mål).

Raycast (API 2.16, desember 2026):

- Widgets: manifest-array `widgets`, fil `src/widgets/<name>.tsx`, malen returneres fra
  `Widget` i `@raycast/api`. Malene er faste; `Widget.Stats` brukes her. 30 s tidsgrense per
  kjøring, ingen minne mellom kjøringer (les fra lagret fil/`Cache`). Handlinger kun via
  ActionPanel; `Action.Push` er ikke tillatt.
- Bakgrunnskommando: `mode: "no-view"` med `interval: "30m"` i manifestet.
- Preferanser er statiske: en dropdown kan ikke fylles fra API. Derfor settes standardkontor
  via en handling (se under), ikke en preferanse-dropdown.
- `disabledByDefault: true` på kommandoer som skal være avslått fra start.
- Store-krav: `author` = Raycast-brukernavn (`eaugum`, bekreftet), MIT, README (vises som
  «About This Extension»), `CHANGELOG.md`, 512×512-ikon som virker i lyst og mørkt, 3–6
  skjermbilder 2000×1250 i `metadata/` uten sensitive data, Title Case, US English, passord-
  preferanser for hemmeligheter, ingen egne konfigurasjonskommandoer, ingen analytics.

## Tilnærminger vurdert

1. **Egen bakgrunnskommando henter, søk og widget leser lagret kopi (valgt).** Én kommando
   (`refresh-busy-data`, no-view, `interval: "30m"`) bytter gjennom kontorene, henter brukere,
   prosjekter og dagens bookinger, lagrer lokalt og går tilbake til standardkontoret. Søket og
   widgeten er raske og bytter aldri kontor.
2. **Widgeten henter.** Avvist: kjører bare hvis widgeten er lagt til, 30 s grense, oppdateres
   bare når den er skjult. Søket ville stått uten data for de uten widget.
3. **Hente når søket åpnes.** Avvist av Eivind: ventetid og kontorbytter mens man holder på.

## Design

### 1. Innlogging (erstatter Alfred-fallback)

- Fjern `src/lib/alfred.ts`, `src/import-alfred-data.tsx`, kommandoen `import-alfred-data` og
  all fallback-logikk i `config.ts`. Fjern også `settings.json`-fallbacken.
- Ny preferanse `busyLogin` (type `password`, `required: true`): JSON som brukeren kopierer fra
  konsollen på app.busy.no:
  ```js
  copy(JSON.stringify({ refreshToken: localStorage.refresh_token, apiKey: localStorage.firebase_api_key }))
  ```
  Tolkes til `{ refreshToken, apiKey }`. Ugyldig JSON eller manglende felt → tydelig feilmelding
  med lenke til guiden. (Bygger velger om to separate felt i tillegg skal støttes som reserve;
  ikke nødvendig.)
- Preferansen `offices` fjernes. Kontorer kommer fra `GET /accounts/me/users` (bare `active`
  brukere), caches lokalt og oppfriskes ved hver henting. Kontornavn = `workspaceName`.
- Eksisterende `busy-db.json` er nøklet på kontornavn. Det beholdes; kontornavnene fra Busy
  matcher i dag de navnene Eivind brukte (Oslo, Riga, TRE, Gøteborg). Bygger bør verifisere
  dette og eventuelt mappe gamle nøkler via workspace-ID, slik at skjulte brukere og
  sammenslåinger ikke går tapt.

### 2. Standardkontor

- Lagres lokalt (`LocalStorage`) som workspace-ID.
- Settes med handlingen «Set as Default Office» i `Switch Busy Workspace` (og som handling i
  søket på kontor-taggen er valgfritt for bygger). Standardkontoret merkes i lista.
- Ikke satt: med ett kontor er det standard automatisk; med flere brukes kontoret som var aktivt
  første gang utvidelsen kjørte, og brukeren får en engangs-toast om at det kan endres.
- Bruk:
  - Bakgrunnshentingen avslutter alltid i standardkontoret.
  - Valg av medlemskap når en person åpnes: standardkontor hvis personen er der → ellers aktivt
    kontor → ellers første (alfabetisk). Gjelder alle, også «meg».
    (Alfred og dagens kode: aktivt kontor → første. Endringen er bevisst.)
  - `Open My Busy Profile` åpner alltid i standardkontoret.
  - `⌘O` «Open in Another Office» beholdes.

### 3. Bakgrunnshenting og lagret kopi

- Ny kommando `refresh-busy-data` (erstatter `refresh-users`), `mode: "no-view"`,
  `interval: "30m"`. Kan også kjøres manuelt og via `⌘R` i søket (manuelt hopper aldri over).
- Av/på styres med Raycast sin innebygde bryter for bakgrunnsoppdatering på kommandoen (finnes
  automatisk for kommandoer med `interval`), ikke en egen preferanse. For Store-installasjoner
  starter den avslått til brukeren har kjørt kommandoen én gang. Derfor: første gang søket
  åpnes uten lagret bookingdata, kjører søket én full henting (med toast «Fetching all
  offices…»), og README forklarer bryteren. Er bakgrunnshentingen av (lagret data eldre enn
  2 t), henter søket bare det aktive kontoret når det åpnes (dagens oppførsel), og bookinger
  vises bare for det.
- Hopp-over-regel: alle kommandoer, og handlinger utført fra widgeten, skriver `lastUsedAt`.
  At widgeten bare vises i Root Search teller ikke.
  Bakgrunnskjøring hopper over hvis `now - lastUsedAt < 5 min`. (Bakgrunnskjøringens egne
  skrivinger teller ikke.) Ingen tidsvinduer, ingen sjekk av nettleseren.
- Per kontor: bytt til kontoret → hent brukere, prosjekter, dagens hourEntries og planner for i
  dag → lagre. Feil i ett kontor stopper ikke de andre. Til slutt: bytt til standardkontoret
  (også ved feil, i `finally`).
- Lås: ikke kjør to hentinger samtidig (f.eks. lås-fil med tidsstempel, utløper etter 2 min).
- Lagring: ny fil `busy-bookings.json` ved siden av `busy-db.json`:
  `{ date, fetchedAt, offices: { [workspaceId]: { fetchedAt, error?, noAccess?, entries[], capacity: {userId: {capacity,totalHours,onLeave,holiday}} } }, projects: {[workspaceId]: {[projectId]: {name, clientName}}} }`.
  Data for en annen dato enn i dag regnes som tom.
- 403 på bookinger/planner for et kontor → `noAccess: true`, ikke en feil.
- Tilgang for vanlige ansatte er ukjent (testet bare som admin). Bygg for begge tilfeller:
  - Hent alltid egne bookinger separat med `GET /users/{myUserId}/hourEntries` i hvert kontor
    (samme runde, mens kontoret er aktivt). Widgeten bruker bare disse, så den virker uansett.
  - Returnerer workspace-kallet 200 men bare egne oppføringer (færre brukere enn forventet og
    bare meg), behandles kontoret som `noAccess` for andre, slik at ingen vises feilaktig som
    «Not booked». Bygger avgjør heuristikken, f.eks. «alle oppføringer har min userId» +
    `canViewOthersTimeline === false` fra `/accounts/me`.

### 4. Søkelisten

- Rad, detaljpanel lukket: navn · det personen gjør nå («Kunde X · Konsept» + «til 12:00»),
  «Available» hvis ledig, «On leave» ved ferie/fravær · kontor-tag(ger) som i dag.
- Rad, detaljpanel åpent: navn + farget prikk (gul booket nå, grå ikke booket, lilla fravær) + kontor.
- «Nå» = oppføring der `startTime ≤ nå < stopTime`, i maskinens lokale tid (tidene er UTC).
- Siden de fleste ikke booker seg, betyr «ingen oppføring» ikke «ledig». Uten oppføring nå vises
  «Not booked» (nøytral grå), aldri «Available». Arbeidstid = personens `dayStart` +
  `dayLength` fra planner; utenfor den, i helg/helligdag eller uten data vises ingen status.
  Ferie (`containsAnnualLeave`/`holiday`) vises som «On leave».
- Detaljpanel (person): eksisterende metadata + seksjon «Today»: «Now: …», tidslinje
  (klokkeslett, prosjekt · beskrivelse) og «Booked x of y h». Mangler tilgang: «No access to
  bookings in Oslo». Viser «Bookings updated 09:42» (fra `fetchedAt`).
- Bookinger vises for personens medlemskap i standard/aktivt kontor (samme valg som ved åpning).
- Nytt filter i nedtrekket: «Not Booked Now» (i arbeidstid, ikke på ferie, ingen oppføring nå).
- Søket oppdaterer fortsatt det aktive kontorets brukere ved åpning (uten bytte), som i dag.

### 5. Widget «Today's Bookings»

- `widgets: [{ name: "todays-bookings", title: "Today's Bookings", description: … }]`, ingen
  `interval` nødvendig (leser bare lagret kopi; oppdateres når den vises). Bygger kan sette
  f.eks. `interval: "5m"` hvis det gir ferskere kort.
- `Widget.Stats` med tre elementer, viktigst først:
  1. value «Kunde X · Konsept», title «Now · until 12:00» (eller «Free now»).
  2. value «Kunde Y · Workshop», title «Next · 12:30» (eller «Nothing more today»).
  3. value «6.5 h», title «of 7.5 h booked», `fraction` 0.87.
- Egne bookinger = mine medlemskap i alle kontorer, slått sammen, fra de separat hentede egne
  oppføringene (se punkt 3).
- Primærhandling: åpne egen tidslinje i standardkontoret. `isStale` + tooltip når data er eldre
  enn 1 time. `Widget.EmptyState` når innlogging mangler eller ingen data finnes.

### 6. Kommandoer etter endringen

| Kommando | Status |
| --- | --- |
| Search Busy Users | beholdes, utvides |
| Open My Busy Profile | beholdes, bruker standardkontor |
| Switch Busy Workspace | beholdes, + «Set as Default Office» |
| Refresh Busy Data | ny (erstatter Refresh Busy Users), bakgrunn 30m |
| Review Busy Users | beholdes, `disabledByDefault` |
| Add Busy User | beholdes, `disabledByDefault` |
| Busy Duplicates | beholdes, `disabledByDefault` |
| Import Alfred Busy Data | fjernes |

### 7. Store-klargjøring

- README (engelsk): hva den gjør, steg-for-steg innlogging med skjermbilder i `media/`
  (konsoll-linjen + manuell vei via Application → Local Storage), standardkontor, bakgrunns-
  henting og at den bytter workspace i Busy, personvern (data lagres bare lokalt), feilsøking
  (utløpt token: logg inn på nytt i Busy og kopier på nytt).
- `help.md`: kort versjon av innloggingsstegene, vises ved preferanse-skjemaet.
- `CHANGELOG.md`, ikon 512×512 (lyst/mørkt), 3–6 skjermbilder i `metadata/` med fiktive navn.
- Titler i Title Case, beskrivelser i US English. `npm run build` og `npm run lint` uten feil.
- Publiseres med `npm run publish` (PR til raycast/extensions). Risiko: uoffisielt API og token
  fra nettleseren kan gi avslag i review. Reserve: GitHub-repo med README for lokal
  installasjon (`npm install && npm run dev`).

## Overlatt til bygger

- Kodestruktur, filnavn i `src/lib/`, hvordan lagret kopi leses i widget (`Cache` vs fil).
- Nøyaktige farger/ikoner, tekst i toasts.
- Verifisere paginering og `toDate`-semantikk på hourEntries, og feltene for ferie/fravær.
- Om interne/ikke-fakturerbare oppføringer uten prosjekt vises som «Internal» eller med tag-navn.

## Beslutninger tatt av meg (Claude), til gjennomsyn

- Én innloggings-preferanse med JSON i stedet for to felt.
- Standardkontor settes via handling i Switch Workspace (preferanse-dropdown er umulig).
- Uten satt standardkontor: kontoret som var aktivt ved første kjøring + engangs-toast.
- 30 minutters intervall, 5 minutters pause etter bruk.
- «Not booked» i stedet for «Available», fordi de fleste ikke booker seg. Filteret heter
  derfor «Not Booked Now».
- Arbeidstid fra planner (`dayStart`/`dayLength`), tider vist i maskinens lokale tid.
- Raycast sin innebygde bakgrunnsbryter i stedet for egen preferanse; søket gjør første henting.
- At widgeten vises teller ikke som bruk for 5-minuttersregelen.
- Stale-merking i widget etter 1 time.
