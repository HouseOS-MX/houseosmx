# World Guest Map geography

Bundled geometry is derived from Natural Earth 1:50m admin-0 countries, version 5.1.2.

- Source: https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_50m_admin_0_countries.geojson
- Terms: https://www.naturalearthdata.com/about/terms-of-use/
- License: public domain. All Natural Earth vector and raster map data are in the public domain.
- Original GeoJSON SHA-256: 3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb

The geometry uses a plate-carree longitude/latitude projection (2.5 SVG units per degree, longitude origin -180, latitude origin 85), with a maximum 0.3 SVG-unit line simplification tolerance. Coordinates are rounded to two decimals. Antarctica is outside the displayed guest map. Natural Earth ISO_A2_EH codes link geometry to the canonical country projection. Multiple Australian geometries sharing AU are combined into one path. Areas without a two-letter code retain neutral NE_ identifiers and cannot manufacture represented countries. Small territories retain their polygons and use markers at Natural Earth's country label coordinates, never individual guest locations.

Country names, guest counts, totals and unresolved context come exclusively from the existing canonical guestCountriesRepresented projection. Geometry has no guest data, network request, tracking or independent country-count policy.
