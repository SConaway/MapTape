# MapTape

**Live: <https://maptape.stevenconaway.me>**

> This is an exclusively vibe-coded application, all written by Claude. Please file an issue (or open a PR)
> for anything you find, and I'll resolve them as I can.

Measure distances on a map: two points, a clicked path, or a freehand trace. Keep several and compare them.
**Share link** puts your measurements in the URL's `#` fragment, which browsers don't send to the server.
Anyone opening it gets them added alongside their own.
Drag dots to adjust a line or path. Press ＋ on a measurement to continue it (for a trace, then drag from its end dot).

    npm install
    npm run dev      # http://localhost:5173
    npm test
    npm run build    # static site in dist/

- Street map: OpenStreetMap standard tiles. Fine for light use; see the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
- Satellite: Esri World Imagery (OpenStreetMap has no imagery). The key-less endpoint is for personal,
  non-commercial use. Before publishing widely, read Esri's terms and set `VITE_ARCGIS_KEY` (see `.env.example`).
- Distances are geodesic on the WGS84 ellipsoid and ignore elevation.
- Measurements are saved in the browser's localStorage. Export/import as GeoJSON.


## Deploy (Cloudflare Workers)

In the Cloudflare dashboard, import this repository under Workers & Pages, then set:

- Project name: `maptape`
- Build command: `npm test && npm run build`
- Deploy command: `npx wrangler deploy`
- Optional build variable: `VITE_ARCGIS_KEY`

Every push to `main` then deploys. To deploy by hand: `npx wrangler login`, then `npm run deploy`.

## License

[MIT](LICENSE) for the code. Map data and imagery keep their providers' terms (see above).
