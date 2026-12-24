import { DataObject, IDataObject } from '@civ-clone/core-data-object/DataObject';
import { LandMassRegistry } from './LandMassRegistry';
import { RuleRegistry } from '@civ-clone/core-rule/RuleRegistry';
import Generator from '@civ-clone/core-world-generator/Generator';
import { IRegistryIterator } from '@civ-clone/core-registry/Registry';
import { ITopology, TopologyId } from './Topology';
import Tile from './Tile';
import LandMass from './LandMass';
export interface IWorld extends IDataObject {
    build(): Promise<World>;
    filter(iterator: IRegistryIterator<Tile>): Tile[];
    forEach(iterator: (item: Tile, i: number) => void): void;
    generatorId(): string | null;
    get(x: number, y: number): Tile;
    height(): number;
    includes(tile: Tile): boolean;
    landMasses(): LandMass[];
    map(iterator: (item: Tile, i: number) => any): any[];
    register(...tiles: Tile[]): void;
    seed(randomNumberGenerator?: () => number): number;
    tiles(): Tile[];
    tileAt(x: number, y: number): Tile | null;
    topology(): ITopology;
    topologyId(): TopologyId;
    width(): number;
    wrapsX(): boolean;
    wrapsY(): boolean;
}
export declare class World extends DataObject implements IWorld {
    static readonly transient: string[];
    private _generator;
    /**
     * Which generator made the world (`Generator#id()`), or `null` for one that
     * doesn't say: saved, unlike `_generator`, so that a rule that plays
     * differently on a particular map (the Earth) can still tell after a load. A
     * world saved before this was recorded has none, and `onHydrated` makes it
     * `null`.
     */
    private _generatorId;
    private _height;
    private _landMassRegistry;
    private _ruleRegistry;
    /**
     * A number drawn once for the world, for rules that work features out from a square's position rather than storing
     * them: Civilization's special resources follow a pattern on the map that this shifts from game to game
     * (`map_rng_state`). Saved, because such a rule asks again whenever a square's terrain changes.
     *
     * `null` until a rule first asks (`seed()`), so a game that never asks draws nothing and plays as it did before the
     * seed existed. A world saved before this was recorded has none, and `onHydrated` makes it `null`.
     */
    private _seed;
    private _tiles;
    /**
     * The registry's tiles in registration order, for `get`.
     *
     * `EntityRegistry.entries()` hands back a defensive copy, which is right for
     * a caller that might sort or splice what it gets and ruinous for a caller
     * that wants one element: `get` copied all 2,400 tiles of a 60x40 world to
     * index one of them, and `Tile.getNeighbour` calls it eight times per tile.
     * Counting the copies over thirty turns found 204,552 calls moving **490
     * million** tile references, 98.5% of all registry copying in the run.
     *
     * Rebuilt lazily and dropped whenever a tile is registered, which is the
     * only way `_tiles` changes — nothing unregisters a tile from the world.
     * Transient: a saved world carries its tiles, and `onHydrated` rebuilds the
     * registry around them.
     */
    private _tileCache;
    /**
     * The shape of the grid: neighbours, distance and surrounding areas, which
     * `Tile` and `Tileset` ask for rather than working out themselves.
     *
     * Built lazily from `_topologyId`, the dimensions and which axes wrap, so it
     * is configuration rather than state and is not saved — a loaded world
     * rebuilds it on first use.
     */
    private _topology;
    /**
     * Which grid the world is on, taken from its generator: saved, unlike
     * `_topology`, so that a loaded world is rebuilt on the same grid. A world
     * saved before this was recorded has none, and `onHydrated` makes it square,
     * the only grid there was.
     */
    private _topologyId;
    private _width;
    /**
     * Whether the world wraps east to west (`_wrapX`) and north to south
     * (`_wrapY`), taken from its generator's topology: saved, like
     * `_topologyId`, so that a loaded world has the edges it was made with. A
     * world saved before these were recorded has neither, and `onHydrated` makes
     * both `true`: every world wrapped both ways then.
     */
    private _wrapX;
    private _wrapY;
    constructor(generator: Generator, ruleRegistry?: RuleRegistry, landMassRegistry?: LandMassRegistry);
    build(): Promise<World>;
    entries(): Tile[];
    filter(iterator: IRegistryIterator<Tile>): Tile[];
    forEach(iterator: (item: Tile, i: number) => void): void;
    generatorId(): string | null;
    /**
     * The tile at (`x`, `y`), wrapped into range on each axis that wraps.
     *
     * On an axis that does not wrap there is no tile outside the world, and
     * asking for one throws a `RangeError`: a caller that has worked out a
     * position for itself and may be off the edge asks `tileAt` instead, which
     * answers `null`. Throwing rather than answering `undefined` keeps this
     * method's promise of a `Tile`, and makes arithmetic that assumed a wrap say
     * so where it happens instead of failing somewhere else later.
     */
    get(x: number, y: number): Tile;
    height(): number;
    includes(tile: Tile): boolean;
    landMasses(): LandMass[];
    map(iterator: (item: Tile, i: number) => any): any[];
    register(...tiles: Tile[]): void;
    /**
     * The world's seed (`_seed`): drawn from `randomNumberGenerator` the first time it is asked for, as a whole number
     * below 32,768 as Civilization's `map_rng_state` is, and the same number every time after, saves and loads included.
     */
    seed(randomNumberGenerator?: () => number): number;
    /**
     * The tile at (`x`, `y`), wrapped into range on each axis that wraps, or
     * `null` if that is off an edge that does not: `get` for a position that
     * may not be on the map. Never `null` in a world that wraps both ways.
     */
    tileAt(x: number, y: number): Tile | null;
    tiles(): Tile[];
    topology(): ITopology;
    topologyId(): TopologyId;
    width(): number;
    /** Whether moving off the left or right edge comes back on the other. */
    wrapsX(): boolean;
    /** Whether moving off the top or bottom edge comes back on the other. */
    wrapsY(): boolean;
    /**
     * Where the tile at (`x`, `y`) is in `_tileCache`, or `-1` off an edge that
     * does not wrap.
     *
     * The world's own arithmetic, from its own saved size and wraps, and not its
     * generator's `coordsToIndex`: a loaded world's generator is a plain one
     * rebuilt from the size and grid, which knows nothing of the edges. On an
     * axis that wraps it is that function's arithmetic exactly, so a world that
     * wraps both ways finds the tiles it always has.
     */
    private indexOf;
    /**
     * Put the registry back around the restored tiles.
     *
     * `_tiles` is an `EntityRegistry` held as a field, and `core-save-game`
     * writes one as an array of its members: the class around a collection is
     * the one thing the format cannot record. So a loaded world arrives with a
     * plain `Tile[]` here, and `tiles()` — `this._tiles.entries()` — hands back
     * an array iterator. Nothing fails at load; the first thing to notice is
     * `Tileset.from` choking on pairs when something asks a tile for its
     * surroundings, several turns into a game that was loaded successfully.
     *
     * The tiles themselves are saved entities and are restored before this runs,
     * so only the container has to be rebuilt.
     *
     * `_topology` is reset here as well. It is transient, and `Game.inject`
     * fails a load that leaves a transient field `undefined`; it has no entry
     * for this one, and needs none, because `topology()` rebuilds it from the
     * restored id and dimensions on first use. A hook runs before that check.
     *
     * A world saved before its topology id was recorded arrives without one.
     * Every world was square then, so it is given `'square'` here, and the next
     * save records it. One saved before its generator's id was recorded is given
     * `null`, as a world from a generator that says nothing is, and one saved
     * before its seed was recorded is given `null`, as a world whose seed nothing
     * has asked for yet is. One saved before a world could have edges says
     * nothing of which axes wrap: both did, so both are made `true`.
     */
    onHydrated(): void;
}
export default World;
