"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Tile = void 0;
const DataObject_1 = require("@civ-clone/core-data-object/DataObject");
const Types_1 = require("@civ-clone/core-terrain/Types");
const RuleRegistry_1 = require("@civ-clone/core-rule/RuleRegistry");
const TerrainChanged_1 = require("./Rules/TerrainChanged");
const Tileset_1 = require("./Tileset");
const Yield_1 = require("@civ-clone/core-yield/Yield");
const YieldModifier_1 = require("./Rules/YieldModifier");
const Yield_2 = require("./Rules/Yield");
class Tile extends DataObject_1.DataObject {
    constructor(x, y, terrain, map, ruleRegistry = RuleRegistry_1.instance) {
        super();
        this._neighbours = [];
        this._yieldCache = new Map();
        this._x = x;
        this._y = y;
        this._terrain = terrain;
        this._map = map;
        this._ruleRegistry = ruleRegistry;
        this.addKey('terrain', 'isCoast', 'isLand', 'isWater', 'x', 'y', 'yields');
    }
    /**
     * The same array as `yields(player)` on a cache hit. A miss returns
     * `undefined` without running any rules or filling the cache.
     */
    cachedYields(player = null) {
        return this._yieldCache.get(player);
    }
    clearYieldCache(player = null) {
        this._yieldCache.delete(player);
    }
    /**
     * The tiles sharing an edge with this one, in the order of
     * `getAdjacentDirections`. At an edge of a world that does not wrap there
     * are fewer: a direction with no tile in it is left out.
     */
    getAdjacent() {
        return this.existing(this.getAdjacentDirections());
    }
    /**
     * The world's edge directions, as a new array each call: a caller may sort
     * or splice what it gets.
     *
     * Typed as the square grid's until the consumers that name these types move
     * to the topology's own.
     */
    getAdjacentDirections() {
        return this._map.topology().edgeDirections().slice();
    }
    /**
     * The tile next to this one in `direction`.
     *
     * At an edge of a world that does not wrap there may be none, and asking
     * for it throws `World#get`'s `RangeError`: ask `neighbour` instead, which
     * answers `null`, wherever the world may have edges.
     */
    getNeighbour(direction) {
        const offset = this._map.topology().offset(direction, this._x, this._y);
        return this._map.get(this._x + offset[0], this._y + offset[1]);
    }
    /**
     * The world's directions, as a new array each call: a caller may sort or
     * splice what it gets.
     */
    getNeighbouringDirections() {
        return this._map.topology().directions().slice();
    }
    /**
     * Every tile next to this one, in the order of `getNeighbouringDirections`.
     * At an edge of a world that does not wrap there are fewer: a direction
     * with no tile in it is left out.
     */
    getNeighbours() {
        if (!this._neighbours.length) {
            this._neighbours = this.existing(this.getNeighbouringDirections());
        }
        return this._neighbours;
    }
    getSurroundingArea(radius = 2) {
        return Tileset_1.default.fromSurrounding(this, radius);
    }
    /**
     * The distance to `tile`, measured the short way round a wrapping world, as
     * the world's topology measures it. `SquareTopology.distance` has the history.
     */
    distanceFrom(tile) {
        return this._map.topology().distance(this._x, this._y, tile.x(), tile.y());
    }
    isCoast() {
        const tile = this;
        return ((tile.isWater() &&
            tile.getNeighbours().some((tile) => tile.isLand())) ||
            (tile.isLand() &&
                tile.getNeighbours().some((tile) => tile.isWater())));
    }
    isLand() {
        return this._terrain instanceof Types_1.Land;
    }
    isNeighbourOf(otherTile) {
        return this.getNeighbours().includes(otherTile);
    }
    isWater() {
        return this._terrain instanceof Types_1.Water;
    }
    map() {
        return this._map;
    }
    /**
     * The tile next to this one in `direction`, or `null` when that is off an
     * edge of a world that does not wrap: `getNeighbour` for a world that may
     * have edges. Never `null` in a world that wraps both ways.
     */
    neighbour(direction) {
        const map = this._map, offset = map.topology().offset(direction, this._x, this._y);
        // A world from a copy of this package that predates edges has no
        // `tileAt`, and wraps both ways, so its `get` always finds a tile.
        if (typeof map.tileAt !== 'function') {
            return map.get(this._x + offset[0], this._y + offset[1]);
        }
        return map.tileAt(this._x + offset[0], this._y + offset[1]);
    }
    score(player = null, values = [[Yield_1.default, 3]]) {
        const yields = this.yields(player);
        return yields
            .map((tileYield) => {
            const [value] = values.filter(([YieldType]) => tileYield instanceof YieldType), weight = value ? value[1] || 1 : 0;
            return tileYield.value() * weight;
        })
            .reduce((total, value) => total + value, 0);
    }
    terrain() {
        return this._terrain;
    }
    /**
     * Gives the tile `terrain`, then processes `TerrainChanged` with the terrain
     * it had. Setting the terrain it already has does nothing.
     */
    setTerrain(terrain) {
        const from = this._terrain;
        if (terrain === from) {
            return;
        }
        this._terrain = terrain;
        this._ruleRegistry.process(TerrainChanged_1.default, this, from, terrain);
    }
    x() {
        return this._x;
    }
    y() {
        return this._y;
    }
    /** The tiles in `directions`, in that order, without those off an edge. */
    existing(directions) {
        const tiles = [];
        for (const direction of directions) {
            const tile = this.neighbour(direction);
            if (tile !== null) {
                tiles.push(tile);
            }
        }
        return tiles;
    }
    yields(player = null) {
        if (!this._yieldCache.has(player)) {
            const tileYields = this._ruleRegistry
                .process(Yield_2.default, this, player)
                .flat();
            this._ruleRegistry
                .process(YieldModifier_1.default, this, player, tileYields)
                .flat();
            this._yieldCache.set(player, tileYields);
        }
        return this._yieldCache.get(player);
    }
}
exports.Tile = Tile;
Tile.transient = ['_neighbours', '_ruleRegistry', '_yieldCache'];
exports.default = Tile;
//# sourceMappingURL=Tile.js.map