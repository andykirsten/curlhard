# Lizenz des Körpermodells (`body.json`)

**Lizenz:** CC0 1.0 Universal (Public Domain Dedication), <https://creativecommons.org/publicdomain/zero/1.0/>

**Quelle:** MakeHuman, Basemesh `hm08` und Morph-Targets,
<https://github.com/makehumancommunity/makehuman> (Branch `master`, Commit `a8bc2d54ff0ac92e78ff71431b1023eda42bf482`)

**Autoren / Rechteinhaber zum Zeitpunkt der CC0-Freigabe** (laut Dateiköpfen): Data Collection AB
(<https://www.datacollection.se>), Joel Palmius, Jonas Hauquier; Targets ursprünglich von Manuel Bastioni.
Projektseite: <http://www.makehumancommunity.org>

## Nachweis (geprüft am 29.11.2026 auf der Quellseite)

- [`LICENSE.md`](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md), Abschnitt C
  "The license for the bundled assets": *"The base mesh and proxies / Targets and modifiers [...] These assets
  have been released under CC0 1.0 Universal."* Die AGPL dort gilt nur für den Programmcode, der hier weder
  verwendet noch ausgeliefert wird.
- [`LICENSE.ASSETS.md`](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.ASSETS.md): voller CC0-Text.
- Jede der verwendeten Dateien trägt im Kopf: *"This asset was explicitly released as CC0 in september 2020."*

CC0 verlangt keine Namensnennung; die Angaben dienen der Nachvollziehbarkeit.

## Verwendete Dateien und Erzeugung

Pfade relativ zu `makehuman/data/` im Repository. Die Rohdateien sind nicht eingecheckt.

| Datei | Gewicht |
| --- | --- |
| `3dobjs/base.obj` (nur Gruppe `body`) | Basis |
| `targets/macrodetails/caucasian-male-young.target` | 1 |
| `targets/macrodetails/universal-male-young-maxmuscle-averageweight.target` | 0.9 |
| `targets/torso/torso-muscle-pectoral-incr.target` | 1 |
| `targets/torso/torso-muscle-dorsi-incr.target` | 1 |
| `targets/torso/torso-vshape-incr.target` | 1 |
| `targets/armslegs/{l,r}-upperarm-muscle-incr.target` | 1 |
| `targets/armslegs/{l,r}-upperarm-shoulder-muscle-incr.target` | 1 |
| `targets/armslegs/{l,r}-lowerarm-muscle-incr.target` | 1 |
| `targets/armslegs/{l,r}-upperleg-muscle-incr.target` | 1 |
| `targets/armslegs/{l,r}-lowerleg-muscle-incr.target` | 1 |

Dateien in ein Verzeichnis `$SRC` laden, dann aus `frontend/` (Bash):

```sh
args=(--target "$SRC/caucasian-male-young.target=1"
      --target "$SRC/universal-male-young-maxmuscle-averageweight.target=0.9")
for t in torso-muscle-pectoral-incr torso-muscle-dorsi-incr torso-vshape-incr \
         {l,r}-{upperarm-muscle,upperarm-shoulder-muscle,lowerarm-muscle,upperleg-muscle,lowerleg-muscle}-incr; do
  args+=(--target "$SRC/$t.target=1")
done
node scripts/build-body-mesh.mjs "$SRC/base.obj" public/models/body.json "${args[@]}"
```

Das Skript skaliert auf 1,8 m Höhe, stellt die Füße auf y=0 und übernimmt die Kanten der Original-Quads
(`quadEdges`). Nach einem Neuaufbau die Muskelregionen in `src/lib/recap/muscleRegions.ts` prüfen.
