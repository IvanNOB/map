# Mapa de Servicios Ghost: reglas del proyecto

Central de despacho, app del repartidor, seguimiento del cliente y panel de
restaurantes de Servicios Ghost (mapa.servicioghost.es). Node.js, Express,
Socket.IO, SQLite o PostgreSQL, y HTML, CSS y JavaScript puro en `public/`.
La usan repartidores y la central en tiempo real, casi siempre desde el celular.

## Antes de tocar algo
1. Trabaja en una rama. A `main` solo llega lo que Ivan aprueba: `main` compila
   y publica la APK del repartidor.
2. **Un tema por archivo, máximo 300 líneas.** Si una parte crece, divídela.
3. **Antes de crear una función, busca si ya existe** (`grep -rn "function nombre" web/ src/`).
4. No inventes pedidos, precios, tarifas, teléfonos ni datos de repartidores.
5. Pregunta antes de cambiar la base de datos, las copias en Firestore, borrar
   información o publicar.
6. No mezcles este proyecto con la tienda (`IvanNOB/servicios-ghost`) ni con GestionPro.
7. Nunca subas llaves, contraseñas, `.env` ni la llave de firma de la APK.

## Qué se edita y qué se genera
| Edita esto | Se genera esto (nunca a mano) |
|---|---|
| `web/js/<nombre>/NN-tema.js` | `public/js/<nombre>.js` |
| `web/css/<nombre>/NN-tema.css` | `public/css/<nombre>.css` |
| `web/html/<nombre>/NN-tema.html` | `public/<nombre>.html` (`index`, `estado` y `driver`) |

Las partes de `web/js/<nombre>/` y `web/html/<nombre>/` son trozos de un mismo bloque, unidos en orden
de número: comparten variables y no llevan `import`. Por eso no se revisan solas.

Del lado del servidor, cada tema es un módulo: los pedidos están en `src/orders/`
(`ayudas`, `consultas`, `crear`, `asignar`, `estado`). El orden en que se
registran importa: `/stats` va antes de `/:id`.

La base se usa siempre desde `db/database.js` y las copias desde
`db/backup-firestore.js`. Por dentro están divididas:
- `db/conexion/` (PostgreSQL y SQLite), `db/esquema/` (tablas) y `db/apagado.js`.
- `db/copias/`: `ajustes`, `estado`, `conexion`, `volcado`, `restaurar` y `nube`.
- Una tabla o columna nueva va en `db/esquema/postgres.js` **y** en `db/esquema/sqlite.js`.

## Después de cambiar algo
```bash
node scripts/construir.mjs    # une las partes de web/ en public/
npm test                      # reglas, GPS, recorrido completo y copias
```
`node scripts/verificar.mjs` revisa archivos generados al día, tamaño de los
archivos, sintaxis y emojis en títulos o botones. Agrega una prueba en `tests/`
para cada comportamiento nuevo.

Las pantallas (escritorio y 360 px) se prueban con `GHOST_QA_BROWSER` (Chromium),
`GHOST_QA_PLAYWRIGHT` y, sin internet, `GHOST_QA_VENDOR` (carpeta con leaflet,
lucide y chart.js); `GHOST_QA_SCREENSHOTS` guarda las capturas.

## Reglas de las pantallas
- Pruébalas a 360 px. Botones de acción de 44 px o más y nada desbordado.
- Sin adornos: nada de emojis en títulos ni en botones con texto. Se conservan
  los pines del mapa, los avisos al celular y los mensajes que salen a WhatsApp.
- El repartidor siempre puede llamar o escribir por WhatsApp al cliente.

## APK del repartidor
- Se firma siempre con la misma llave (secretos de GitHub, ver `mobile/FIRMA.md`).
  Sin la llave la compilación se detiene: nunca publiques una APK con otra firma.
- Antes de publicar, sube `version` y `versionCode` en `public/apk/version.json`.
- La prueba en el celular está en `mobile/PRUEBA-CELULAR.md`.

## GPS
- Cada punto lleva `event_id`: un reintento no lo repite y un punto viejo no
  mueve la moto hacia atrás (`tests/location-*.test.js`). No quites eso.

## Todavía por mejorar
- Ningún archivo pasa de 300 líneas. Si uno crece, divídelo: no lo anotes en
  `PENDIENTES` de `scripts/verificar.mjs`.
- `db/` toca los datos reales y las copias: cámbialo solo con Ivan y con
  `npm run test:backup-local`.
- Los nombres de las partes de `web/` salieron de los comentarios del código; si
  uno no dice bien su tema, renómbralo conservando el número.
