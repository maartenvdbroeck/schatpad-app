# Schatpad

Schatpad stelt wandelingen voor over bewegwijzerde wandelknooppunten, met onderweg zo veel mogelijk geocaches. De eerste versie werkt voor de Belgische Westkust, van De Panne tot Nieuwpoort.

- Rondjes en wandelingen van A naar B, van 1 tot 8 km.
- Start waar je bent: Schatpad berekent op je toestel de weg te voet naar de wandeling.
- Kies een GPX-bestand met je eigen geocaches, uit c:geo of een andere app. De wandeling met de meeste caches staat bovenaan.
- Lees de uitleg van een cache en log hem met één tik in je eigen logboek.
- Bewaar een route als GPX.

## Je bestand blijft bij jou

Schatpad leest je bestand in je browser. Het gaat naar geen enkele server, en er staan geen geocaches in deze repo. Ook je logboek staat alleen in je browser.

Werkt er iets niet? Onderaan maak je een debugrapport. Je ziet eerst wat erin staat en verstuurt het zelf als openbare melding op GitHub. Je locatie en je caches staan er niet in.

Schatpad hoort niet bij Geocaching.com, Opencaching of c:geo.

## Welke bestanden werken

GPX-bestanden met de soort van elke cache, ook in een zip zoals een pocket query. LOC-bestanden werken niet, want daarin ontbreekt de soort.

## Zelf draaien

```sh
npm start                  # http://localhost:8080
npm install && npm test
```

De app is een gewone webpagina zonder bouwstap. Data vernieuwen:

```sh
pip install -r scripts/requirements.txt
python scripts/haal_data.py
```

## Bronnen en licenties

- Code: [MIT](LICENSE).
- Wandelnetwerk (`data/netwerk.json`): [Toerisme Vlaanderen](https://metadata.vlaanderen.be/srv/api/records/621a818c-273b-4d33-86fa-0fc9d549b786), "Open data, geen gebruiksbeperkingen".
- Kaart (`data/kaart.json`), straten en paden (`data/straten.json`) en de percentages natuur en onverhard: © [OpenStreetMap-bijdragers](https://www.openstreetmap.org/copyright) via [Overture Maps Foundation](https://overturemaps.org). Deze databestanden vallen onder de [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
- Hoogte (`data/hoogtes.json`, en de hoogte van kruispunten in `data/straten.json`): bewerkt uit het [Digitaal Hoogtemodel Vlaanderen II, DTM, raster, 1 m](https://metadata.vlaanderen.be/srv/api/records/f52b1a13-86bc-4b64-8256-88cc0d1a8735), gemeten van 2013 tot 2015. Bron: Digitaal Vlaanderen. [Modellicentie voor gratis hergebruik v1.0](https://data.vlaanderen.be/id/licentie/modellicentie-gratis-hergebruik/v1.0).
- [Leaflet](https://leafletjs.com) (BSD-2-Clause) en het lettertype Overpass (SIL OFL), zie `vendor/`.
