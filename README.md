# Enfierrado — demo slice

Un juego de hot rod online con el espíritu de **Street Rod** (1989, California Dreams).
Los jugadores corren entre ellos y contra bots, compran y colocan partes, y apuestan
los cedulos (pink slips).

Este repo es un **demo slice**: las tres cosas con más probabilidades de matar el
proyecto, construidas y testeadas. No es el juego completo.

```
npm install
npm test        # 35 tests
npm run demo    # una sesión completa en la terminal
npm run dev     # demo en el navegador en http://localhost:5173
```

---

## Qué prueba este demo

Los tres riesgos, en orden de cuán probable es que maten el proyecto:

### 1. La carrera es determinista

`src/sim/race.ts` corre a **72.8 Hz** fijos —la tasa de timer del original— con cada
tirada de random tomada de un PRNG con semilla. Misma build + misma semilla = mismo
resultado, en cualquier máquina, para siempre.

Esto es lo que hace que el server sea autoritativo y que el ranking signifique algo.
Si la sim se desvía, cada leaderboard y cada cedulo son mentira.

Probado por: `la misma semilla da el mismo resultado, siempre`.

### 2. La economía no se puede farmear

Street Rod 3 salió con dos bugs de economía que habrían sido catastróficos con
jugadores reales:

| Bug | Qué pasaba | Arreglo acá |
|---|---|---|
| *Las partes de stock de un auto valen más que el auto* | El Corvette 1956 costaba $1350 con $3205 de partes de stock. Comprás el auto, lo despiezás, vendés las partes: ganancia garantizada. | `stockPartsValue(car) < car.price` para cada auto, verificado por la suite de tests. |
| *Un auto perdido en pink slips dejaba sus partes atrás* | El ganador se iba con tu auto, vos te quedabas con el motor, la caja y las cubiertas como repuestos gratis. **Perder era un premio.** | Un pink slip transfiere el auto **y todas las partes colocadas en él**. |

Arreglado también: un motor de stock podía venderse una y otra vez, plata gratis.

Probado por: `despiezar un auto y vender las partes no puede dar ganancia`,
`INVARIANTE: un pink slip transfiere el auto y cada parte colocada en él`,
`un motor de stock no puede venderse una y otra vez`.

### 3. El loop 1v1 funciona de punta a punta

Comprás un auto en el clasificado, corréis el ladder, ganás plata, la gastás en
partes, corréis de nuevo, escalás. Además hay un bot para el modo 1v1 asincrónico.

Probado por: `ganar un peldaño avanza el ladder`, y el script completo del demo.

---

## Bugs que este demo atrapó antes de que costaran algo

Todos fueron encontrados por los tests, en una tarde. Cada uno habría sido caro
de encontrar después.

| Bug | Consecuencia |
|---|---|
| `settlePinkSlips` **reemplazaba** el auto del ganador en vez de sumar el tomado | El ganador perdía el auto con el que corrió. Toda la economía de pink slips, rota. |
| `carValue` contaba dos veces las partes de un auto despiezado | Un auto despiezado valía más que uno completo. Plata infinita. |
| El valor de un auto ignoraba sus mejoras colocadas | Despiezar un auto tuneado *aumentaba* el patrimonio neto. |
| El ladder guardaba una **segunda copia** de la lista de motores | El bot Master Deluxe no tenía motor, así que nunca terminaba una carrera. |
| `speed * 3.6` convertía km/h a m/s **al revés** | Las carreras terminaban en un segundo aproximadamente. |
| El chequeo de over-rev aplicaba a cajas automáticas | Los autos llegaban a su velocidad máxima justo en el corte y fundían el motor. Cada carrera un DNF. |
| El primer peldaño del ladder era **más rápido que el auto más barato** | Un jugador nuevo nunca podía ganar, nunca ganaba plata, nunca mejoraba. La economía quedaba bloqueada en el primer peldaño. |
| El auto más barato costaba más que la plata inicial | Con $750 no se podía comprar nada. La economía no tenía peldaño de abajo. |

---

## Arquitectura

```
browser (canvas 2D, 320x200 pixel art)
   |  HTTP JSON, mismo origen
   v
node http server
   |-- economy  (funciones puras, server autoritativo)
   |-- sim      (determinista, 72.8 Hz)
   `-- postgres (schema en db/schema.sql)
```

Un solo lenguaje, TypeScript, en ambos lados. El código de simulación se comparte:
el cliente lo renderiza, el server lo decide.

### Por qué TypeScript y no Godot

Godot 4 + C# **no puede exportar a la web**: *"Projects written in C# using Godot 4
currently cannot be exported to the web platform."* Eso deja afuera itch.io y el
juego en el navegador.

Godot con GDScript funciona, pero el build web pesa decenas de megas y los modelos
de autos System 24 / SR3 tienen 0.8-1.1M de triángulos cada uno. El juego original
es pixel art de 320x200. La física del original es un modelo arcade:
`forward_speed`, `tan(steer) / wheelbase`, ratios por marcha. Unas 400 líneas de
TypeScript, y el build del navegador pesa unos kilobytes.

### Por qué la simulación vive en el server

El cliente manda intención, nunca resultados:

- `POST /api/buy-car` — el server aplica las reglas
- `POST /api/fit` — el server chequea slot, familia y marca
- `POST /api/sell-offer` — **el server** tira la oferta, el cliente no puede
  empujarla hacia arriba
- `POST /api/race-ladder` — **el server** elige la semilla, así el cliente no
  puede elegir una afortunada

### Por qué el modo 1v1 asincrónico va primero

El multijugador simultáneo necesita netcode, predicción y un server mucho más
grande. El 1v1 asincrónico no necesita nada de eso: el server simula los dos autos
y decide. La economía, que es el corazón de Street Rod, funciona igual en ambos.

Los bots del ladder son algo aparte y más barato. Son deterministas por peldaño.

---

## La estructura

```
src/
  core/
    catalog.ts     partes y autos, precios calibrados para que la economía sea segura
    rng.ts         PRNG con semilla, cero Math.random en la sim
  sim/
    race.ts        la carrera determinista, 72.8 Hz
    ladder.ts      ladder de bots
  economy/
    rules.ts       reglas puras: comprar, vender, colocar, quitar, pink slips
  server/
    routes.ts      la API
    index.ts       API de producción
    dev.ts         API + cliente en un solo puerto
  demo/
    headless.ts    una sesión completa en la terminal
  tools/
    calibrate.ts   imprime tiempos de cuarto de milla, se usó para calibrar BASE_ACCEL
web/
  index.html       el cliente del navegador
  main.js
db/
  schema.sql       9 tablas y una vista de leaderboard
test/
  economy.test.ts
  sim.test.ts
```

---

## Las reglas de la economía

La plata está en centavos enteros en todos lados, incluida la base de datos. Un
dólar float se desvía, y en un juego donde los jugadores se comercian autos,
la deriva se convierte en robo.

**Los invariantes**, todos verificados por tests:

1. Las partes de stock de un auto cuestan menos que el auto.
2. Despiezar un auto y vender cada parte da pérdida.
3. Un pink slip transfiere el auto y cada parte colocada en él. Nada se duplica,
   nada queda atrás.
4. Una oferta de venta está entre el 50% y el 90% del precio nominal, nunca más.
5. Un auto despiezado vale el 10% del precio nominal, más lo que le quede puesto.
6. Un auto vale su precio nominal más las mejoras colocadas sobre el stock.
7. El auto más barato se paga con los $750 con los que arranca un jugador.
8. El primer peldaño del ladder es ganable con el auto de entrada de stock.

Las reglas 1, 2, 3 y 8 son las que impiden que la economía se farmee.
Las reglas 7 y 8 son las que evitan que un jugador nuevo se quede trabado.

---

## Números

Cuarto de milla, mejor de 20 corridas:

| Auto | Stock | Tuneado |
|---|---|---|
| 1938 Chevrolet Master Deluxe | 20.36 s | 17.12 s |
| 1932 Ford Coupe | 16.15 s | 14.37 s |
| 1957 Ford Fairlane 500 | 15.51 s | 13.85 s |
| 1956 Corvette | 15.67 s | 13.78 s |
| 1960 Corvette | 15.43 s | 13.57 s |

El ladder, del ganable hasta el Rey:

```
0 Big Mike    23.77 s   1938 Chevrolet Master Deluxe
1 Rusty       23.41 s   1938 Chevrolet Master Deluxe
2 Sal         18.04 s   1932 Ford Coupe
3 Duke        16.95 s   1932 Ford Coupe
4 Junior      16.07 s   1957 Ford Fairlane 500
5 The Kid     15.06 s   1957 Ford Fairlane 500
6 Red         14.73 s   1956 Corvette
7 Chainsaw    13.90 s   1956 Corvette
8 Moonbeam    12.62 s   1960 Corvette
9 The King    11.96 s   1960 Corvette
```

El peldaño 0 a 23.77 s contra un auto de entrada stock a 20.36 s: un jugador
nuevo gana su primera carrera. Esa brecha es intencional.

---

## Costos

| Ítem | $/mes |
|---|---|
| Fly.io `shared-cpu-1x` 1GB | $6.70 |
| Postgres administrado, Developer | $4.00 |
| Volume, 10GB | $1.50 |
| **Total** | **~$12.20** |

Región `gru` (São Paulo) para Latinoamérica, que también aloja el Postgres
administrado. itch.io para el cliente: hosting gratis, revenue share abierto
0-100%, por defecto 10%.

GameLift no entra en consideración. El ejemplo de AWS para un juego de cartas 1v1
con 10.000 CCU de pico cuesta **$3.237/mes**.

---

## Qué falta construir todavía

- La capa de base de datos. El schema existe y fue aplicado, pero el server
  guarda los jugadores en memoria.
- Multijugador en tiempo real. Todo es HTTP request/response por ahora.
- El catálogo completo de autos y partes. Cinco autos, veinte partes.
- El garage como lugar físico. Las reglas existen; la escena 3D-ish no.
- Cuentas. Un string `playerId` hace las veces de autenticación.
- Las carreras de ruta, la policía, la cárcel y el calendario.

---

## Legal

**"Street Rod" es marca registrada de MK Consultancy.** El juego de 1989 y
Street Rod 2 siguen bajo copyright, liberados como freeware pero no open source.
Los autos, la música y los gráficos del original no son nuestros para distribuir.

Street Rod 3 es MIT y es un remake independiente, no el juego original. Sus
modelos de autos son CC BY 4.0 de Sketchfab, acreditados en su `CREDITS.md`, y
se reutilizan con atribución. Chequear las marcas registradas de cualquier
nombre de auto de los años 50 antes de imprimirlo en una caja: Studebaker,
Packard e International Harvester fueron marcas reales.
