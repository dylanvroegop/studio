# Automatische aannemersuren

De Aannemer-pagina vraagt bij openen, na opslaan, bij weekwissels en iedere vijf minuten automatisch `POST /api/aannemer/gps` op. Invoer wordt tijdens ophalen tijdelijk geblokkeerd; met onopgeslagen wijzigingen start geen nieuwe import. De bestaande `POST /api/tracking/monitor` voert dezelfde import uit zonder geopende app, mits de bestaande vijfminutenworkflow actief is.

## Adressen en historie

- Projectadressen worden server-side geocodeerd met dezelfde bestaande Google-sleutel als de handmatige adreskoppeling. Alleen nauwkeurige, niet-partiële resultaten worden gebruikt. Fouten blijven zichtbaar en worden opnieuw geprobeerd.
- Nieuwe of gewijzigde adressen/coördinaten resetten de historische scan. Begin: vroegste van de bestaande administratie, `gps_work_settings.enabled_from`, eerder gecontroleerde weken en dertig dagen geleden. De geopende week wordt direct gecontroleerd; oudere historie volgt in batches.
- Er worden uitsluitend GPS-punten gelezen van het geconfigureerde Traccar-apparaat voor `CALVORA_USER_ID`. Andere gebruikers krijgen geen toegang tot deze tracker.
- Dezelfde `buildGpsSessionDrafts` als bij eigen klanten bepaalt bezoeken. Minimaal acht minuten, radius 150 meter. Dubbelzinnige overlappende projecten worden niet automatisch toegewezen. Lange gaten op hetzelfde project tellen niet mee; tussenritten volgen de bestaande bezoekberekening. Heen/terug telt niet als arbeid.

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
