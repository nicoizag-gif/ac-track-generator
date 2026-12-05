# AC Track Generator

App web (React + Vite + TypeScript) para generar circuitos de **Assetto Corsa** desde un mapa, con **elevación real**, y descargar la carpeta lista para **Content Manager**. Corre 100% en el navegador (sin backend): se puede subir tal cual a Vercel.

## Arrancar

```powershell
npm install
npm run dev        # http://localhost:5173
npm run build      # genera dist/ (estático, para Vercel: framework "Vite")
npm test           # genera out/test_gba.zip con un circuito de prueba (Node, sin internet)
```

## Cómo se usa

1. **Trazado**: tres formas, combinables:
   - **Puntos libres**: clic en el mapa (vista satélite) para calcar un autódromo o inventar uno. Clic cerca del trazado inserta un punto; arrastrar mueve; clic derecho borra.
   - **Por calles**: tildá "Los puntos nuevos siguen calles" (o activalo por punto). El tramo que llega a ese punto se traza con OSRM sobre la red vial de OSM (perfil a pie, así no lo frenan los contramanos).
   - **Autódromo de OSM**: "Autódromos de OSM en la vista" trae los `highway=raceway` del área; tocá los tramos que forman el circuito y "Usar seleccionados". Se convierten en puntos editables.
2. Elegí la largada (clic en un punto → "Largada acá") o dejala automática (la recta más larga).
3. **Generar con elevación real**: baja los tiles de terreno (AWS Terrain Tiles / Terrarium) y arma la geometría. Revisá la vista 3D.
4. **Descargar ZIP** y **arrastralo a la ventana de Content Manager** (lo instala solo). O descomprimilo en `assettocorsa/content/tracks/`.

## Decorar (pestaña 2)

- **Esenciales (con colisión)**: guardarraíl, muro de cubiertas, muro de hormigón, alambrado (tramos: clic inicio + clic fin) y pilas de cubiertas (puntual).
- **Decorativos (sin colisión)**: tribuna, edificio de boxes, árbol, grupo de árboles, torre de iluminación, cartel. Miran solos hacia la pista (o se rotan a mano).
- **Superficies**: grava (`GRAVEL`) y tierra/barro (`DIRT`): se dibuja el contorno y ese terreno cambia de textura y de física.

Los objetos se generan con formas simples dentro del mismo .kn5; las colisiones son paredes invisibles `1WALL`.

## Qué genera

```
<carpeta>/
  <carpeta>.kn5        modelo: asfalto, banquinas pintadas, pianos en curvas, terreno, paredes invisibles, línea de largada
  map.png              mapa para la app de AC
  data/map.ini
  data/surfaces.ini    ROAD / GRASS / KERB / WALL
  ui/ui_track.json     nombre, largo, sentido, geotags, boxes
  ui/outline.png, ui/preview.png
```

Objetos lógicos: `AC_START_0..n` (grilla), `AC_PIT_0..n`, `AC_HOTLAP_START_0`, `AC_TIME_0_L/R`. Ejes con la convención de AC: Y arriba, Z hacia adelante.

## Cómo funciona (src/core)

| Archivo | Qué hace |
|---|---|
| `kn5.ts` | Escritor binario de .kn5 v5 (texturas PNG embebidas, materiales `ksPerPixel`, mallas partidas en bloques de menos de 65 536 vértices). |
| `path.ts` | Catmull-Rom centrípeta cerrada, remuestreo cada 2 m, suavizado gaussiano, curvatura, offsets con corrección de pliegues. |
| `dem.ts` | Lectura de tiles Terrarium (`altura = R·256 + G + B/256 − 32768`) con interpolación bilineal. |
| `build.ts` | Altura de la pista suavizada a lo largo del recorrido; el terreno es una triangulación de Delaunay que comparte exactamente los vértices del borde de pista (sin huecos ni escalones) y se funde con el terreno real a lo largo de ~35 m. |
| `export.ts` | Arma los .ini, el json, los PNG y el ZIP. |

## Limitaciones de esta primera versión

- **Sin línea de IA** (`ai/fast_lane.ai`): se puede correr en práctica, hotlap y carrera sin rivales. Para jugar contra la IA hay que grabarla manejando la pista con una herramienta de grabación de AI spline.
- **Sin calle de boxes**: los boxes quedan sobre la pista, detrás de la grilla.
- **Sin cruces ni puentes**: si dos tramos se superponen, la app avisa.
- **Sin objetos** (árboles, tribunas, guardarraíles visibles). Las paredes del perímetro son invisibles.
- La elevación viene de SRTM (~30 m de resolución) en Argentina, y de 3DEP o EU-DEM en EE.UU. y Europa. Por eso se suaviza: los desniveles grandes son reales, los baches no.
- La imagen satelital se usa sólo para calcar: no se exporta al juego.

## Créditos de datos

© OpenStreetMap contributors (Overpass, OSRM, Nominatim) · AWS Terrain Tiles (Mapzen/Terrarium) · Imágenes © Esri.
Formato kn5 basado en el trabajo de ingeniería inversa de Thomas Hagnhofer / moppius (blender-assetto-corsa-tools) y jes (kn5-converter).
