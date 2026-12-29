# Schatpad

Schatpad stelt wandelingen voor over bewegwijzerde wandelknooppunten, met onderweg zo veel mogelijk geocaches. De app laadt de streek waar je bent of waar je op inzoomt.

- Rondjes en wandelingen van A naar B, tot 30 km.
- Start waar je bent: Schatpad berekent op je toestel de weg te voet naar de wandeling.
- Kies een GPX-bestand met je eigen geocaches, uit c:geo of een andere app. De wandeling met de meeste caches staat bovenaan.
- Lees de uitleg van een cache en log hem met één tik in je eigen logboek.
- Bewaar een route als GPX.

## Je bestand blijft bij jou

Schatpad leest je bestand in je browser. Het gaat naar geen enkele server, en er staan geen geocaches in deze repo. Ook je logboek staat alleen in je browser. Je kunt Schatpad ook koppelen met een eigen private GitHub-repo: het haalt dan de bestanden uit de map `caches` op als je de app opent. De sleutel daarvoor blijft in je browser en gaat alleen naar GitHub.

Werkt er iets niet? Onderaan maak je een debugrapport. Je ziet eerst wat erin staat en verstuurt het zelf als openbare melding op GitHub. Je locatie en je caches staan er niet in.

Schatpad hoort niet bij Geocaching.com, Opencaching of c:geo.

## Welke bestanden werken

GPX-bestanden met de soort van elke cache, ook in een zip zoals een pocket query. LOC-bestanden werken niet, want daarin ontbreekt de soort.

## Zelf draaien

```sh
npm start                  # http://localhost:8080
npm install && npm test
```

De app is een gewone webpagina zonder bouwstap. De wandelroutes staan per vak van ongeveer 11 bij 11 km in `gebieden/`. Een land toevoegen of vernieuwen (vraagt [osmium-tool](https://osmcode.org/osmium-tool/)):

```sh
pip install -r bak/requirements.txt
bak/land.sh europe/luxembourg luxemburg
node scripts/maak_gebieden.mjs gebieden luxemburg
```

De bestanden in `data/` zijn die van de eerste versie, voor de Westkust. De proeven gebruiken ze nog.

## Waar komt de wandeling vandaan?

- Met bewegwijzerde routes in de buurt loopt een wandeling daarover: wandelknooppunten, lokale wandelingen en langeafstandspaden.
- Zonder zulke routes, of in een land dat nog niet in `gebieden/` staat, maakt Schatpad een rondje over gewone paden en rustige straten. Daar staan geen bordjes en is er geen hoogte.

De kaart komt van [OpenFreeMap](https://openfreemap.org). Die server ziet welke stukken kaart je opvraagt, dus welke streek je bekijkt.

## Bronnen en licenties

- Code: [MIT](LICENSE).
- Wandelroutes, plekken, haltes en de percentages natuur en onverhard in `gebieden/`: © [OpenStreetMap-bijdragers](https://www.openstreetmap.org/copyright), via [Geofabrik](https://download.geofabrik.de). Deze databestanden vallen onder de [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
- Wandelnetwerk in Vlaanderen: [Toerisme Vlaanderen](https://metadata.vlaanderen.be/srv/api/records/621a818c-273b-4d33-86fa-0fc9d549b786), "Open data, geen gebruiksbeperkingen".
- Kaart: OpenFreeMap, © [OpenMapTiles](https://www.openmaptiles.org/), gegevens van OpenStreetMap.
- Hoogte: afgeleid van Copernicus DEM GLO-30. © DLR e.V. 2010-2014 en © Airbus Defence and Space GmbH 2014-2018, geleverd onder COPERNICUS door de Europese Unie en ESA; alle rechten voorbehouden.
- Hoogte in Vlaanderen: bewerkt uit het [Digitaal Hoogtemodel Vlaanderen II, DTM, raster, 1 m](https://metadata.vlaanderen.be/srv/api/records/f52b1a13-86bc-4b64-8256-88cc0d1a8735), gemeten van 2013 tot 2015. Bron: Digitaal Vlaanderen. [Modellicentie voor gratis hergebruik v1.0](https://data.vlaanderen.be/id/licentie/modellicentie-gratis-hergebruik/v1.0).
- De eerste kaart in `data/`: OpenStreetMap via [Overture Maps Foundation](https://overturemaps.org), ODbL.
- [Leaflet](https://leafletjs.com) (BSD-2-Clause) en het lettertype Overpass (SIL OFL), zie `vendor/`.
