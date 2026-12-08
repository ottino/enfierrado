/**
 * Catálogo: partes y autos.
 *
 * Los precios son números propios del DEMO, calibrados para que las partes de
 * stock de cualquier auto valgan estrictamente menos que el auto mismo.
 * Street Rod 3 salió con precios placeholder donde las partes de stock de un
 * auto sumaban más que el auto (Corvette 1956: auto $1350, partes de stock
 * $3205). Eso convertía "comprar auto, despiezarlo, vender las partes" en
 * ganancia garantizada, lo que es fatal en cuanto hay jugadores reales
 * comerciando. Cada auto de este catálogo se verifica contra ese invariante
 * por la suite de tests.
 */

/** Dónde vive una parte en el auto. */
export type Slot =
  | 'engine'
  | 'transmission'
  | 'wheels'
  | 'tires'
  | 'heads'
  | 'intake'
  | 'carb'
  | 'distributor'
  | 'air_cleaner'
  | 'camshaft'
  | 'exhaust'
  | 'muffler'
  | 'rear_end'
  | 'springs'
  | 'shocks'
  | 'mounts';

export type PartKind =
  | 'engine'
  | 'transmission'
  | 'wheels'
  | 'tires'
  | 'head'
  | 'intake'
  | 'carb'
  | 'distributor'
  | 'air_cleaner'
  | 'camshaft'
  | 'exhaust'
  | 'muffler'
  | 'rear_end'
  | 'springs'
  | 'shocks'
  | 'mounts';

export interface PartDef {
  id: string;
  name: string;
  kind: PartKind;
  /** Slot que ocupa esta parte. */
  slot: Slot;
  /** Precio nominal en dólares. */
  price: number;
  /** Familia de motor, para las partes que solo entran en una familia. */
  family?: string;
  /** Marca, para las partes que solo entran en una marca. */
  make?: string;
  /** Aporte de potencia. */
  hp?: number;
  /** Aporte de velocidad máxima, en km/h. */
  vmax?: number;
  /** CFM del carburador, para el matching de flujo de aire contra el cid del motor. */
  cfm?: number;
  /** Grip, 1..5. Solo las cubiertas llevan este valor. */
  grip?: number;
  /** Masa en kg. Las ruedas cuentan doble porque hay que acelerarlas. */
  mass?: number;
  /** Pulgadas cúbicas, para el matching de flujo de aire. */
  cid?: number;
  /** Verdadero para las partes que vienen de fábrica con el auto. */
  stock?: boolean;
}

export interface CarDef {
  id: string;
  name: string;
  make: string;
  year: number;
  /** Precio nominal en dólares. */
  price: number;
  /** Masa del chasis en kg. */
  mass: number;
  /** Familia de motor alrededor de la que está construido el auto. */
  family: string;
}

/** Las partes colocadas de un auto, por slot. */
export type Build = Partial<Record<Slot, string>>;

/** Motores. */
export const ENGINES: PartDef[] = [
  // Stovebolt: el Chevy six barato de los primeros años. El punto de entrada
  // del ladder.
  {
    id: 'eng_stovebolt_216',
    name: 'Chevy Stovebolt 216',
    kind: 'engine',
    slot: 'engine',
    price: 180,
    family: 'chevy-stovebolt',
    make: 'Chevrolet',
    hp: 95,
    vmax: 120,
    cid: 216,
    stock: true,
  },
  // Flathead: barato, pocas revoluciones, par bajo. El hot rod barato
  // correcto para la época.
  {
    id: 'eng_flathead',
    name: 'Ford Flathead V8',
    kind: 'engine',
    slot: 'engine',
    price: 600,
    family: 'ford-flathead',
    make: 'Ford',
    hp: 150,
    vmax: 145,
    cid: 226,
    stock: true,
  },
  {
    id: 'eng_yblock',
    name: 'Ford Y-Block V8',
    kind: 'engine',
    slot: 'engine',
    price: 850,
    family: 'ford-yblock',
    make: 'Ford',
    hp: 190,
    vmax: 175,
    cid: 292,
    stock: true,
  },
  {
    id: 'eng_sbc_265',
    name: 'Chevy 265 Small Block',
    kind: 'engine',
    slot: 'engine',
    price: 1200,
    family: 'chevy-sbc',
    make: 'Chevrolet',
    hp: 165,
    vmax: 180,
    cid: 265,
    stock: true,
  },
  {
    id: 'eng_sbc_327',
    name: 'Chevy 327 Small Block',
    kind: 'engine',
    slot: 'engine',
    price: 1500,
    family: 'chevy-sbc',
    make: 'Chevrolet',
    hp: 210,
    vmax: 215,
    cid: 327,
  },
  {
    id: 'eng_hemi_426',
    name: 'Chrysler 426 Hemi',
    kind: 'engine',
    slot: 'engine',
    price: 3200,
    family: 'chrysler-hemi',
    make: 'Chrysler',
    hp: 425,
    vmax: 275,
    cid: 426,
  },
];

export const TRANSMISSIONS: PartDef[] = [
  {
    id: 'trans_auto3',
    name: 'Automatic 3-Speed',
    kind: 'transmission',
    slot: 'transmission',
    price: 0,
    stock: true,
  },
  {
    id: 'trans_close_ratio',
    name: 'Close-Ratio 4-Speed',
    kind: 'transmission',
    slot: 'transmission',
    price: 850,
  },
];

export const HEADS: PartDef[] = [
  {
    id: 'heads_stock',
    name: 'Stock Cylinder Heads',
    kind: 'head',
    slot: 'heads',
    price: 0,
    stock: true,
  },
  {
    id: 'heads_finned',
    name: 'Finned Aluminum Heads',
    kind: 'head',
    slot: 'heads',
    price: 450,
    hp: 18,
  },
];

export const INTAKES: PartDef[] = [
  {
    id: 'intake_stock',
    name: 'Stock Intake',
    kind: 'intake',
    slot: 'intake',
    price: 0,
    stock: true,
  },
  {
    id: 'intake_4b',
    name: 'Four-Barrel Intake',
    kind: 'intake',
    slot: 'intake',
    price: 320,
    hp: 12,
  },
  {
    id: 'intake_blower',
    name: '6-71 Blower Intake',
    kind: 'intake',
    slot: 'intake',
    price: 2600,
    hp: 110,
  },
];

export const CARBS: PartDef[] = [
  {
    id: 'carb_2b',
    name: 'Two-Barrel Carburettor',
    kind: 'carb',
    slot: 'carb',
    price: 0,
    stock: true,
    cfm: 200,
  },
  {
    id: 'carb_4b',
    name: 'Performance Four-Barrel',
    kind: 'carb',
    slot: 'carb',
    price: 280,
    hp: 22,
    cfm: 480,
  },
  {
    id: 'carb_tri',
    name: 'Tri-Power Setup',
    kind: 'carb',
    slot: 'carb',
    price: 700,
    hp: 40,
    cfm: 620,
  },
];

export const DISTRIBUTORS: PartDef[] = [
  {
    id: 'dist_stock',
    name: 'Stock Distributor',
    kind: 'distributor',
    slot: 'distributor',
    price: 0,
    stock: true,
  },
  {
    id: 'dist_msd',
    name: 'MSD Distributor',
    kind: 'distributor',
    slot: 'distributor',
    price: 180,
    hp: 10,
  },
];

export const AIR_CLEANERS: PartDef[] = [
  {
    id: 'cleaner_stock',
    name: 'Stock Air Cleaner',
    kind: 'air_cleaner',
    slot: 'air_cleaner',
    price: 0,
    stock: true,
  },
  {
    id: 'cleaner_chrome',
    name: 'Chrome Air Cleaner',
    kind: 'air_cleaner',
    slot: 'air_cleaner',
    price: 90,
  },
];

export const CAMSHAFTS: PartDef[] = [
  {
    id: 'cam_stock',
    name: 'Stock Camshaft',
    kind: 'camshaft',
    slot: 'camshaft',
    price: 0,
    stock: true,
  },
  {
    id: 'cam_race',
    name: 'Race Camshaft',
    kind: 'camshaft',
    slot: 'camshaft',
    price: 550,
    hp: 35,
  },
];

export const EXHAUSTS: PartDef[] = [
  {
    id: 'exhaust_stock',
    name: 'Stock Exhaust',
    kind: 'exhaust',
    slot: 'exhaust',
    price: 0,
    stock: true,
  },
  {
    id: 'exhaust_headers',
    name: 'Tube Headers',
    kind: 'exhaust',
    slot: 'exhaust',
    price: 380,
    hp: 20,
  },
];

export const MUFFLERS: PartDef[] = [
  {
    id: 'muffler_stock',
    name: 'Stock Muffler',
    kind: 'muffler',
    slot: 'muffler',
    price: 0,
    stock: true,
  },
  {
    id: 'muffler_glasspack',
    name: 'Glasspack Muffler',
    kind: 'muffler',
    slot: 'muffler',
    price: 140,
    hp: 10,
  },
];

export const REAR_ENDS: PartDef[] = [
  {
    id: 'rear_stock',
    name: 'Stock Rear End',
    kind: 'rear_end',
    slot: 'rear_end',
    price: 0,
    stock: true,
  },
  {
    id: 'rear_355',
    name: '3.55 Ratio Rear End',
    kind: 'rear_end',
    slot: 'rear_end',
    price: 240,
  },
  {
    id: 'rear_411',
    name: '4.11 Ratio Rear End',
    kind: 'rear_end',
    slot: 'rear_end',
    price: 320,
  },
];

export const WHEELS: PartDef[] = [
  {
    id: 'wheels_stock',
    name: 'Stock Wheels',
    kind: 'wheels',
    slot: 'wheels',
    price: 0,
    stock: true,
    mass: 30,
  },
  {
    id: 'wheels_mag',
    name: 'Magnesium Wheels',
    kind: 'wheels',
    slot: 'wheels',
    price: 340,
    mass: 18,
  },
];

export const TIRES: PartDef[] = [
  {
    id: 'tires_bias',
    name: 'Bias-Ply Tires',
    kind: 'tires',
    slot: 'tires',
    price: 0,
    stock: true,
    grip: 2,
  },
  {
    id: 'tires_radial',
    name: 'Radial Tires',
    kind: 'tires',
    slot: 'tires',
    price: 160,
    grip: 3,
  },
  {
    id: 'tires_slick',
    name: 'Slick Tires',
    kind: 'tires',
    slot: 'tires',
    price: 320,
    grip: 5,
  },
];

export const SPRINGS: PartDef[] = [
  {
    id: 'springs_stock',
    name: 'Stock Springs',
    kind: 'springs',
    slot: 'springs',
    price: 0,
    stock: true,
  },
  {
    id: 'springs_race',
    name: 'Race Springs',
    kind: 'springs',
    slot: 'springs',
    price: 180,
  },
];

export const SHOCKS: PartDef[] = [
  {
    id: 'shocks_stock',
    name: 'Stock Shocks',
    kind: 'shocks',
    slot: 'shocks',
    price: 0,
    stock: true,
  },
  {
    id: 'shocks_adjustable',
    name: 'Adjustable Shocks',
    kind: 'shocks',
    slot: 'shocks',
    price: 210,
  },
];

export const MOUNTS: PartDef[] = [
  {
    id: 'mounts_swap',
    name: 'Engine Swap Mounts',
    kind: 'mounts',
    slot: 'mounts',
    price: 220,
    make: 'Chevrolet',
  },
  {
    id: 'mounts_swap_ford',
    name: 'Engine Swap Mounts',
    kind: 'mounts',
    slot: 'mounts',
    price: 220,
    make: 'Ford',
  },
];

export const ALL_PARTS: PartDef[] = [
  ...ENGINES,
  ...TRANSMISSIONS,
  ...HEADS,
  ...INTAKES,
  ...CARBS,
  ...DISTRIBUTORS,
  ...AIR_CLEANERS,
  ...CAMSHAFTS,
  ...EXHAUSTS,
  ...MUFFLERS,
  ...REAR_ENDS,
  ...WHEELS,
  ...TIRES,
  ...SPRINGS,
  ...SHOCKS,
  ...MOUNTS,
];

export const PART_BY_ID = new Map<string, PartDef>(ALL_PARTS.map((p) => [p.id, p]));

export const CARS: CarDef[] = [
  // Autos de entrada baratos. El original arranca a un jugador con $750, así
  // que tiene que haber algo que comprar con eso, o la economía no tiene
  // peldaño de abajo.
  {
    id: 'car_master_1938',
    name: '1938 Chevrolet Master Deluxe',
    make: 'Chevrolet',
    year: 1938,
    price: 620,
    mass: 1180,
    family: 'chevy-stovebolt',
  },
  {
    id: 'car_coupe_1932',
    name: '1932 Ford Coupe',
    make: 'Ford',
    year: 1932,
    price: 1250,
    mass: 1150,
    family: 'ford-flathead',
  },
  {
    id: 'car_fairlane_1957',
    name: '1957 Ford Fairlane 500',
    make: 'Ford',
    year: 1957,
    price: 1050,
    mass: 1450,
    family: 'ford-yblock',
  },
  {
    id: 'car_corvette_1956',
    name: '1956 Corvette',
    make: 'Chevrolet',
    year: 1956,
    price: 1350,
    mass: 1300,
    family: 'chevy-sbc',
  },
  {
    id: 'car_corvette_1960',
    name: '1960 Corvette',
    make: 'Chevrolet',
    year: 1960,
    price: 1500,
    mass: 1250,
    family: 'chevy-sbc',
  },
];

/** La build de stock de un auto: con lo que viene de fábrica. */
export function stockBuildOf(car: CarDef): Partial<Record<Slot, string>> {
  const engine = ENGINES.find((e) => e.family === car.family && e.stock);
  return {
    engine: engine?.id,
    transmission: 'trans_auto3',
    heads: 'heads_stock',
    intake: 'intake_stock',
    carb: 'carb_2b',
    distributor: 'dist_stock',
    air_cleaner: 'cleaner_stock',
    camshaft: 'cam_stock',
    exhaust: 'exhaust_stock',
    muffler: 'muffler_stock',
    rear_end: 'rear_stock',
    wheels: 'wheels_stock',
    tires: 'tires_bias',
    springs: 'springs_stock',
    shocks: 'shocks_stock',
  };
}

/**
 * Valor nominal total de las partes colocadas de un auto.
 *
 * Invariante: esto debe ser estrictamente menor que el precio del propio
 * auto para cada auto, o "comprar, despiezar, vender las partes" se vuelve
 * plata gratis. Los precios placeholder de Street Rod 3 rompieron esto y es
 * la regla de economía más importante de este diseño.
 */
export function stockPartsValue(car: CarDef): number {
  const build = stockBuildOf(car);
  let total = 0;
  for (const partId of Object.values(build)) {
    const part = partId ? PART_BY_ID.get(partId) : undefined;
    if (part) total += part.price;
  }
  return total;
}

export function part(id: string): PartDef {
  const p = PART_BY_ID.get(id);
  if (!p) throw new Error(`unknown part: ${id}`);
  return p;
}

export function car(id: string): CarDef {
  const c = CARS.find((x) => x.id === id);
  if (!c) throw new Error(`unknown car: ${id}`);
  return c;
}
