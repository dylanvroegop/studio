# Calvora Widgets

Installeer **Calvora-Widgets.apk** via Personal → Widgets. Maak daar een eenmalige koppelcode en plak deze binnen vijf minuten in de Android-app. Voeg op het startscherm een Calvora-widget toe en kies het gegeven per exemplaar.

Voor een Knab-spaarrekening gebruik je het IBAN of het achtcijferige spaarnummer zoals Knab het toont. Neem het beginsaldo en de peiltijd tegelijk over. Overboekingen op de peildag zonder exacte boektijd vragen om beoordeling. Overboekingen rechtstreeks tussen twee spaarrekeningen ontbreken in de betaalrekeningfeed. Gebruik hiervoor correcties op beide rekeningen of stem beide saldi opnieuw af. Bij twijfel over de dekking toont Calvora een melding. Het brontijdstip kan ouder zijn dan het moment waarop Android synchroniseert.

WorkManager vraagt elke vijftien minuten een update aan. Android en Samsung kunnen de uitvoering uitstellen. Bij langdurige vertraging kun je Calvora Widgets onder Instellingen → Batterij uit de sluimerende apps halen. De pijl op de widget vraagt direct een verversing aan.

## Bouw en release

De GitHub-workflow gebruikt Gradle 8.9, JDK 17 en Android SDK 35. De PR bouwt een test-APK met een aparte pakketnaam, draait de webtests en controleert widgetgedrag op een Android-emulator. Een push naar main genereert een genummerde GitHub Release.

Calvora verifieert eerst de GitHub Actions-run, de resultaten van de Android-, emulator- en webjobs en de SHA-256 van het volledige build-artifact. Alleen voor die exacte APK maakt de server een Android v2-ondertekenblok. De blijvende RSA-identiteit staat uitsluitend in de servercollectie `widget_release_private/android-v1` van de bestaande Firestore-database. Neem die collectie op in reguliere besloten back-ups. De downloadbare release en GitHub Actions ontvangen uitsluitend de publieke handtekening. Google's apksigner controleert de uiteindelijke APK vóór publicatie.

## Gegevens

De app gebruikt een niet-exporteerbare Android Keystore-apparaatsleutel en een versleutelde offline cache. Na intrekking wist het toestel de cache zodra de server bij een volgende verbinding de toegang weigert. De widget heeft geen toegang tot mutatieroutes. Er is één centrale snapshot per toestelverversing, ongeacht het aantal widgetexemplaren.
