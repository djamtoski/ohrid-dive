# Ohrid Below (working title)

Lake Ohrid, centred on the Bay of Bones, in two looks, **Illustrated** (inked, blue) and **Realistic** (colours taken from photographs, reflective water). An artist's version: not for diving or navigation.

```powershell
npm install
npm run dev     # http://localhost:5174  (add ?look=realistic to open in that look)
npm run build   # type-check and static build in dist/
```

By Marko Djamtoski ([LinkedIn](https://linkedin.com/in/marko-djamtoski), [GitHub](https://github.com/djamtoski)).

**L** look, **T** time of day (day, sunset, night), **M** sound, **J** logbook, **F** fly. "Aerial" and "From the lake" frame the two reference photographs.

| | Free camera | Walk & swim (**G**) |
|---|---|---|
| Look | drag | drag (wheel: camera distance) |
| Move | WASD, Shift faster | WASD, Shift faster |
| Space / C | up / down | jump or swim up / dive (looking down while swimming forward also dives) |
| Other | | **E** climb a ladder, **V** first person |

**Kayak (K)** and **boat (B)**: W forward, S back, A / D steer, Shift faster, **E** get out, V first person. You can also board with E from the jetty, the shallows or the water. The kayak turns on the spot and reaches shallower water; the boat is faster. Getting out puts you on a ladder's deck, on the jetty or shore if one is beside you, and otherwise in the water.

**Fly (F)**: W / S power, A / D bank, Space nose up (take off at 86 km/h), C nose down, Shift boost, E get out on the water, V cockpit. Low power sinks the plane gently onto the water; touching land puts it back at the bay.

Walk the walkway, platform, jetty and shore. Railing gaps with ladders lead into the water, and a jump clears a railing. You swim once the water is deeper than the chest. Needs a keyboard.

Checks (dev server console): `(await import('/src/dev/routes.ts')).checkRoutes()` and `(await import('/src/dev/boat-routes.ts')).checkBoats()`

| File | What it holds |
|---|---|
| `src/theme.ts` | Both looks: scene and interface colours |
| `src/site.ts` | The plan, traced in aerial-photo pixels, and the fit to map metres |
| `src/data/bay.json` | Mapped shoreline, fort outline, height grid (derived data, see below) |
| `src/terrain.ts` | Ground and lake bed |
| `src/kit.ts` | Model builder; thatch, plank, stone and ground detail drawn in the shader |
| `src/world.ts` | Pile village, walkway, jetty, buildings, paths, planting |
| `src/diver.ts`, `src/avatar.ts` | Walking, swimming, diving, the diver's camera and figure |
| `src/boats.ts`, `src/boat-models.ts` | Kayak and boat: handling, boarding, camera, wake, models |
| `src/solids.ts` | What a person bumps into |
| `src/dev/` | Development-only route checks (not in the build) |
| `src/lake.ts`, `src/data/lake.json` | The rest of the lake: coarse terrain, Ohrid old town with Kaneo, St. Naum, towns |
| `src/flight.ts` | The floatplane |
| `src/sound.ts`, `src/logbook.ts` | Synthesised sound; the diver's logbook |
| `src/life.ts` | Weeds, rocks, sponges, fish, specks, bubbles |
| `src/renderer.ts` | Water, reflections, underwater effects, ink lines, sky and mountain backdrop |

## What is real and what is not
- **From map data:** shoreline beyond the photo, fort outline, hill heights (coarse).
- **Traced by eye from a reference aerial photo:** platform, huts, walkway, jetty, museum, paths, cabins, planting. Fitted to OpenStreetMap: 24 of 25 traced huts matched mapped huts, median error about 1.4 m (a little over 3 m at worst).
- **From map data, lake-wide:** the lake outline, hills (113 m grid), Ohrid old town and St. Naum buildings and walls (heights estimated), town and village positions.
- **Estimated or invented:** building heights, the waterfront terrace, all lake depths and everything on the lake bed, wildlife. Houses round towns and villages are placed at random near each place, not real buildings.

The reference photographs are not included in the app or the repository, and no images are used as textures.

## Publishing on GitHub Pages
`.github/workflows/deploy.yml` builds and publishes every push to `main`. In the GitHub repository set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The address is `https://<user>.github.io/<repository>/`.

## Credits and licences
- Shoreline and outlines © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). `src/data/bay.json` is derived from them: keep the credit visible, and if you distribute that data it stays under ODbL.
- Heights: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS Open Data, from Mapzen ([attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)). Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers. SRTM terrain data courtesy of the U.S. Geological Survey.
- three.js (MIT). Fredoka and Nunito Sans from Google Fonts (SIL Open Font License).

## Not built yet
Collision with underwater rocks and wildlife, touch movement, detailed underwater areas outside the bay, an automated flight check.
