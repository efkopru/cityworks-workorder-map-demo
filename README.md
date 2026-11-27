# Work orders on the map: interactive demo

An interactive web map of maintenance work orders matched to the GIS assets they touched, drawn
as a points layer and a lines layer. It shows what a SQL Server pipeline that puts Cityworks work
orders on ArcGIS maps produces, using made-up data.

**Live demo:** https://efkopru.github.io/cityworks-workorder-map-demo/

![The demo: filters and legend, a map of a made-up town with point and line work orders, and a work-order detail panel](docs/preview.webp)

Everything is synthetic. The town is drawn in a flat coordinate space rather than on real map
tiles, so no location corresponds to a real place, and the assets and 84 work orders are
generated at random.

## What it shows

- **Lines layer:** work orders whose asset matched a line in the GIS cache (water mains, sewer
  mains, street segments), drawn along the asset.
- **Points layer:** everything else that has a location: point assets, polygon assets such as
  sidewalk panels at the center of their outline, and work orders without a usable GIS shape at
  their own coordinates. Those last ones use hollow symbols.
- **Not drawn:** work orders with neither a shape nor coordinates. They stay in the list and the
  coverage table.
- **Filters:** the finish-date window (7, 14 or 30 days, like the procedure's `@DaysBack`), the
  two layers, and asset types. Counts and the coverage table follow the filters, and each work
  order is on exactly one layer, so they add up.
- **Detail:** click a symbol or a row in the list to see the work order's asset, dates, where it
  is drawn and why, the Public Dashboard flag and its comments.

## Run it locally

```bash
python -m http.server 8000
```

Then open http://localhost:8000. Leaflet loads from unpkg, so the page needs a network
connection.

## Regenerate the data

```bash
python scripts/generate_demo_data.py
```

The script uses only the Python standard library and a fixed seed, so it rebuilds the same
`data.js` every time. Change `SEED` or `N_WORK_ORDERS` for a different town or more work orders.

## Built with

Leaflet 1.9.4 with `CRS.Simple`, plain HTML, CSS and JavaScript (no build step), and Python for
the synthetic data.

## License

MIT; see [LICENSE](LICENSE). Leaflet, loaded from unpkg, has its own BSD 2-Clause license.
