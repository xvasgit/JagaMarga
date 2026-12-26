# Road data

Run `python scripts/fetch_roads.py` to create `roads.geojson` here. The server does not start without it.

`roads.geojson` is ignored by Git, because the licence of the Bina Marga and Jakarta Satu data is not stated.

| Data | Source |
|---|---|
| Toll, national and provincial roads, and the two single roads (corridors) | [Bina Marga map server](https://gisportal.binamarga.pu.go.id/arcgis/rest/services) |
| Boundary of Jakarta, without Kepulauan Seribu | [Jakarta Satu](https://jakartasatu.jakarta.go.id) |
| `extra_roads.geojson`: Rawa Buntu-Ciater Barat, De Latinos and Legenda Wisata. Selected by hand; the way ids are in the file. In Git | [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL |
| Boundary of Gunung Putri | [OpenStreetMap](https://www.openstreetmap.org/relation/19957690) contributors, ODbL. Bina Marga lists this district without a shape |
