"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.World = void 0;
const DataObject_1 = require("@civ-clone/core-data-object/DataObject");
const LandMassRegistry_1 = require("./LandMassRegistry");
const RuleRegistry_1 = require("@civ-clone/core-rule/RuleRegistry");
const Built_1 = require("./Rules/Built");
const Shaped_1 = require("./Rules/Shaped");
const EntityRegistry_1 = require("@civ-clone/core-registry/EntityRegistry");
const Tile_1 = require("./Tile");
const LandMass_1 = require("./LandMass");
const topologies_1 = require("./topologies");
const core_random_1 = require("@civ-clone/core-random");
/**
 * The id of the grid `topology` is on.
 *
 * A generator's topology can come from another copy of this package than the
 * one `World` is loaded from: `core-world-generator` depends on `core-world`,
 * so a project whose two versions do not match has two copies, as this
 * package's own tests do. One from before `id()` was added has no id. Its
 * class cannot be compared with this copy's, so it is recognised by name: a
 * `SquareTopology` is a generator's default grid and is recorded as square.
 * Any other grid from such a copy is refused rather than saved as the wrong
 * one.
 */
const topologyIdOf = (topology) => {
    var _a;
    const { id } = topology;
    if (typeof id === 'function') {
        return id.call(topology);
    }
    const name = (_a = topology.constructor) === null || _a === void 0 ? void 0 : _a.name;
    if (name === 'SquareTopology') {
        return 'square';
    }
    throw new Error(`World: the generator's topology (${name || 'unnamed'}) has no id(): the copy of core-world that core-world-generator uses predates topology ids, so which grid it is cannot be recorded.`);
};
/**
 * Whether `topology` wraps on the axis `wraps` asks about.
 *
 * Read from the generator's topology, as its id is, and for the same reason
 * it may come from another copy of this package. Every copy that has
 * topologies has `wrapsX` and `wrapsY`, but anything that says nothing is
 * taken to wrap, as every world did before a world could have edges.
 */
const wrapOf = (topology, wraps) => {
    const method = topology[wraps];
    return typeof method === 'function' ? method.call(topology) !== false : true;
};
class World extends DataObject_1.DataObject {
    constructor(generator, ruleRegistry = RuleRegistry_1.instance, landMassRegistry = LandMassRegistry_1.instance) {
        var _a, _b;
        super();
        /**
         * A number drawn once for the world, for rules that work features out from a square's position rather than storing
         * them: Civilization's special resources follow a pattern on the map that this shifts from game to game
         * (`map_rng_state`). Saved, because such a rule asks again whenever a square's terrain changes.
         *
         * `null` until a rule first asks (`seed()`), so a game that never asks draws nothing and plays as it did before the
         * seed existed. A world saved before this was recorded has none, and `onHydrated` makes it `null`.
         */
        this._seed = null;
        this._tiles = new EntityRegistry_1.default(Tile_1.default);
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
        this._tileCache = null;
        /**
         * The shape of the grid: neighbours, distance and surrounding areas, which
         * `Tile` and `Tileset` ask for rather than working out themselves.
         *
         * Built lazily from `_topologyId`, the dimensions and which axes wrap, so it
         * is configuration rather than state and is not saved — a loaded world
         * rebuilds it on first use.
         */
        this._topology = null;
        this._generator = generator;
        // Optional: a generator from a copy of core-world-generator older than
        //  `id()` says nothing.
        this._generatorId = (_b = (_a = generator.id) === null || _a === void 0 ? void 0 : _a.call(generator)) !== null && _b !== void 0 ? _b : null;
        this._height = generator.height();
        this._landMassRegistry = landMassRegistry;
        this._width = generator.width();
        this._ruleRegistry = ruleRegistry;
        const topology = generator.topology();
        this._topologyId = topologyIdOf(topology);
        this._wrapX = wrapOf(topology, 'wrapsX');
        this._wrapY = wrapOf(topology, 'wrapsY');
        this.addKey('height', 'tiles', 'width');
    }
    async build() {
        const tiles = await this._generator.generate(), landTiles = [];
        tiles.forEach((terrain, i) => {
            const tile = new Tile_1.default(i % this._width, Math.floor(i / this._width), terrain, this, this._ruleRegistry);
            this.register(tile);
            if (tile.isLand()) {
                landTiles.push(tile);
            }
        });
        while (landTiles.length) {
            const currentQueue = landTiles.slice(0, 1), continent = [];
            while (currentQueue.length) {
                const currentTile = currentQueue.shift();
                // This should never be hit
                if (!landTiles.includes(currentTile)) {
                    continue;
                }
                landTiles.splice(landTiles.indexOf(currentTile), 1);
                continent.push(currentTile);
                currentTile.getNeighbours().forEach((tile) => {
                    if (!landTiles.includes(tile) || !tile.isLand()) {
                        return;
                    }
                    currentQueue.push(tile);
                });
            }
            this._landMassRegistry.register(new LandMass_1.default(continent));
        }
        // The land first, then everything that's placed on it (players, huts).
        this._ruleRegistry.process(Shaped_1.default, this);
        this._ruleRegistry.process(Built_1.default, this);
        return this;
    }
    entries() {
        return this._tiles.entries();
    }
    filter(iterator) {
        return this.entries().filter(iterator);
    }
    forEach(iterator) {
        return this._tiles.forEach(iterator);
    }
    generatorId() {
        return this._generatorId;
    }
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
    get(x, y) {
        // Falsy rather than `=== null`: `Game.inject` is what puts a transient
        // field back after a load, and one it has no entry for arrives as
        // `undefined`. That is asserted against — `tests/engine/inject.ts` caught
        // exactly this, before `_tileCache` was added to `Game.inject`'s caches —
        // but the guard costs nothing and what it prevents is `undefined[index]`
        // deep inside a loaded game.
        if (!this._tileCache) {
            this._tileCache = this._tiles.entries();
        }
        const index = this.indexOf(x, y);
        if (index === -1) {
            throw new RangeError(`World#get(${x}, ${y}): there is no tile there: the world is ${this._width}x${this._height} and does not wrap ${this._wrapX !== false
                ? 'north to south'
                : this._wrapY !== false
                    ? 'east to west'
                    : 'east to west or north to south'}. Use tileAt for a position that may be off the edge.`);
        }
        return this._tileCache[index];
    }
    height() {
        return this._height;
    }
    includes(tile) {
        return this._tiles.includes(tile);
    }
    landMasses() {
        return this._landMassRegistry.entries();
    }
    map(iterator) {
        return this._tiles.map(iterator);
    }
    register(...tiles) {
        this._tiles.register(...tiles);
        this._tileCache = null;
    }
    /**
     * The world's seed (`_seed`): drawn from `randomNumberGenerator` the first time it is asked for, as a whole number
     * below 32,768 as Civilization's `map_rng_state` is, and the same number every time after, saves and loads included.
     */
    seed(randomNumberGenerator = core_random_1.instance) {
        if (this._seed === null) {
            this._seed = Math.floor(randomNumberGenerator() * 0x8000);
        }
        return this._seed;
    }
    /**
     * The tile at (`x`, `y`), wrapped into range on each axis that wraps, or
     * `null` if that is off an edge that does not: `get` for a position that
     * may not be on the map. Never `null` in a world that wraps both ways.
     */
    tileAt(x, y) {
        // Falsy rather than `=== null`, for the reason given in `get`.
        if (!this._tileCache) {
            this._tileCache = this._tiles.entries();
        }
        const index = this.indexOf(x, y);
        return index === -1 ? null : this._tileCache[index];
    }
    tiles() {
        return this.entries();
    }
    topology() {
        // Falsy rather than `=== null`, for the reason given in `get`.
        if (!this._topology) {
            // `createTopology` validates the dimensions, and throws for an id it
            // does not know.
            this._topology = (0, topologies_1.default)(this._topologyId, this._width, this._height, { x: this._wrapX !== false, y: this._wrapY !== false });
        }
        return this._topology;
    }
    topologyId() {
        return this._topologyId;
    }
    width() {
        return this._width;
    }
    /** Whether moving off the left or right edge comes back on the other. */
    wrapsX() {
        return this._wrapX !== false;
    }
    /** Whether moving off the top or bottom edge comes back on the other. */
    wrapsY() {
        return this._wrapY !== false;
    }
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
    indexOf(x, y) {
        const width = this._width, height = this._height;
        // `!== false`, here and wherever the two are read: a world from a save
        // made before they were recorded has neither until `onHydrated` has run,
        // and anything that asks in between must find it wrapping, as it was.
        if (this._wrapX !== false) {
            while (x < 0) {
                x += width;
            }
            x = x % width;
        }
        else if (!(x >= 0 && x < width)) {
            return -1;
        }
        if (this._wrapY !== false) {
            while (y < 0) {
                y += height;
            }
            y = y % height;
        }
        else if (!(y >= 0 && y < height)) {
            return -1;
        }
        return y * width + x;
    }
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
    onHydrated() {
        const tiles = this._tiles;
        this._topology = null;
        if (this._topologyId === undefined) {
            this._topologyId = 'square';
        }
        if (this._generatorId === undefined) {
            this._generatorId = null;
        }
        if (this._seed === undefined) {
            this._seed = null;
        }
        if (this._wrapX === undefined) {
            this._wrapX = true;
        }
        if (this._wrapY === undefined) {
            this._wrapY = true;
        }
        if (!Array.isArray(tiles)) {
            return;
        }
        this._tiles = new EntityRegistry_1.default(Tile_1.default);
        this.register(...tiles);
    }
}
exports.World = World;
World.transient = [
    '_generator',
    '_landMassRegistry',
    '_ruleRegistry',
    '_tileCache',
    '_topology',
];
exports.default = World;
//# sourceMappingURL=World.js.map