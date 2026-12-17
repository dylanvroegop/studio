# Automatische aannemersuren

De Aannemer-pagina vraagt bij openen, na opslaan, bij weekwissels en iedere vijf minuten automatisch `POST /api/aannemer/gps` op. Invoer wordt tijdens ophalen tijdelijk geblokkeerd; met onopgeslagen wijzigingen start geen nieuwe import. De bestaande `POST /api/tracking/monitor` voert dezelfde import uit zonder geopende app, mits de bestaande vijfminutenworkflow actief is.

## Adressen en historie

- Projectadressen worden server-side geocodeerd met dezelfde bestaande Google-sleutel als de handmatige adreskoppeling. Alleen nauwkeurige, niet-partiële resultaten worden gebruikt. Fouten blijven zichtbaar en worden opnieuw geprobeerd.
- Nieuwe of gewijzigde adressen/coördinaten resetten de historische scan. Begin: vroegste van de bestaande administratie, `gps_work_settings.enabled_from`, eerder gecontroleerde weken en dertig dagen geleden. De geopende week wordt direct gecontroleerd; oudere historie volgt in batches.
- Er worden uitsluitend GPS-punten gelezen van het geconfigureerde Traccar-apparaat voor `CALVORA_USER_ID`. Andere gebruikers krijgen geen toegang tot deze tracker.
- Een automatisch bezoek vereist acht minuten binnen 150 meter. Bij meerdere mogelijke locaties telt het punt niet mee. Stops van twee tot acht minuten met minstens drie verschillende meetmomenten staan ter controle op de dagkaart. Vink een stop alleen aan als deze bij het project hoort en sla op.
- De werkdag loopt van de eerste projectaankomst tot het laatste gemeten projectmoment. Heen- en terugrit tellen niet mee. Een expliciete betaalde start kan eerder liggen. De tijd tussen aannemersprojecten telt eenmaal bij het volgende project. Eigen klanturen en de bijbehorende wisselritten worden apart gehouden.
- Controleer pauzes, gaten boven twintig minuten en de voorlopige eindtijd. Een kortere herlevering met minder punten mag het bestaande tijdvak niet inkorten. Vandaag en gisteren worden na vier minuten opnieuw opgevraagd, vijf eerdere dagen na een uur.
- De berekeningsversie zit in de vingerafdruk. Een nieuwe rekenregel reset de historische scan en maakt oude meetresultaten ongeldig, zodat automatische dagen opnieuw worden berekend zonder op de cachetermijn te wachten.

## Diagnose zonder boekingen

De Supabase-planning roept elke vijf minuten `/api/aannemer/monitor` aan. Een geslaagde cron-uitvoering bewijst alleen dat het verzoek is verstuurd. Controleer ook de HTTP-status en bij 503 de foutcode van de monitor of het veld `syncError` in het worker-document.

Voer in een vertrouwde omgeving met de bestaande serverconfiguratie `node scripts/check-contractor-gps.cjs 2026-12-16 2026-12-17` uit. Dit leest uitsluitend de tracker en toont aantallen. Exitcode 1 betekent een fout, 2 een dag zonder bruikbare punten. Deel geen tokens of ruwe ritten.

- Controleer vóór uitrol de bindingen en leesrechten voor TRACCAR_SERVER_URL, TRACCAR_API_TOKEN, TRACCAR_DEVICE_IDENTIFIER en GOOGLE_GEOCODING_API_KEY in App Hosting. Gebruik alleen de bedoelde trackerhost.
- Controleer bij tracker_config de omgevingsvariabelen, bij tracker_http_401 of tracker_http_403 de autorisatie, bij tracker_device de apparaatkoppeling en bij tracker_network de bereikbaarheid.
- Bij own_context zijn de eigen klanturen of locaties niet beschikbaar. Bij save of invalid_state moet de opgeslagen administratie worden gecontroleerd. De import mag niet op eigen initiatief klanturen overslaan.
- Na goedgekeurde uitrol moeten twee opeenvolgende controles slagen. Vergelijk de waarnemingen met de dagkaart, handcorrecties en eerder gefactureerde weken. Roep voor een alleen-lezencontrole geen monitor- of synchronisatieroute aan. Deze kunnen gegevens opslaan en meldingen versturen.

## Behoud van invoer

De afgeleide dagen krijgen bron `gps_auto`. Bestaande handmatige dagen en gecontroleerde oude GPS-dagen worden niet overschreven. Ook een expliciete correctie naar nul blijft behouden (`gpsManual`). Materiaalregels en notities blijven staan. Gefactureerde weken zijn onveranderlijk.

Een aparte GPS-meting blijft naast handmatige uren zichtbaar, inclusief verschil, projectverdeling, pauzeaftrek en waarschuwingen. Alleen expliciet toepassen vervangt een handmatige registratie, via een dialoog in de app.

Opslag gebruikt Firestore:

- `users/{uid}/contractor/private`: administratie en revisie, bestaande structuur.
- `users/{uid}/contractor/private/gpsDays/{date}`: afgeleide meetresultaten, geen ruwe routepunten.
- `users/{uid}/contractor/gpsSync`: scanbegin, cursor, locatievingerafdruk en tijdelijke verwerkingslock.

Netwerkfouten behouden eerdere registraties. Een gewijzigd projectadres tijdens ophalen maakt dat resultaat ongeldig. Een transactie leest de nieuwste handmatige invoer opnieuw. Opslaan kan eigen wijzigingen samenvoegen met tussentijdse GPS-importen; conflicterende handmatige wijzigingen geven een fout en behouden de invoer in het scherm.

## Verificatie

`npm run test:contractor:gps`, `npm run test:contractor`, `node --test scripts/gps-monitor.test.cjs`, `npm run typecheck`, `npm run build`.

Lokale browsercontrole gebruikt een tijdelijke fixture met de echte Aannemer-pagina. Geen live administratie wijzigen voor schermtests. Controleer mobiel op 390 px: vergelijking, handmatig corrigeren en opslaan, GPS opnieuw ophalen en in-app bevestiging. Verwijder de fixture voor oplevering.
