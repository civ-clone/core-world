import {
  IDataObject,
  DataObject,
} from '@civ-clone/core-data-object/DataObject';
import { Land, Water } from '@civ-clone/core-terrain/Types';
import {
  RuleRegistry,
  instance as ruleRegistryInstance,
} from '@civ-clone/core-rule/RuleRegistry';
import Player from '@civ-clone/core-player/Player';
import { SquareDirection, SquareEdgeDirection } from './SquareTopology';
import Terrain from '@civ-clone/core-terrain/Terrain';
import TerrainChanged from './Rules/TerrainChanged';
import Tileset from './Tileset';
import World from './World';
import Yield from '@civ-clone/core-yield/Yield';
import YieldModifier from './Rules/YieldModifier';
import YieldRule from './Rules/Yield';

/** The square grid's edge directions: an alias kept for consumers. */
export type IAdjacentTiles = SquareEdgeDirection;
/** The square grid's directions: an alias kept for consumers. */
export type INeighbouringTiles = SquareDirection;

type IYieldCache = Map<Player | null, Yield[]>;
export type IYieldMap = [typeof Yield, number];

export interface ITile extends IDataObject {
  cachedYields(player: Player | null): Yield[] | undefined;
  clearYieldCache(player: Player | null): void;
  getAdjacent(): Tile[];
  getAdjacentDirections(): IAdjacentTiles[];
  getNeighbour(direction: INeighbouringTiles): Tile;
  neighbour(direction: INeighbouringTiles): Tile | null;
  getNeighbouringDirections(): INeighbouringTiles[];
  getNeighbours(): Tile[];
  getSurroundingArea(radius: number): Tileset;
  distanceFrom(tile: Tile): number;
  isCoast(): boolean;
  isLand(): boolean;
  isNeighbourOf(otherTile: Tile): boolean;
  isWater(): boolean;
  map(): World;
  score(player: Player | null, values: IYieldMap[]): number;
  terrain(): Terrain;
  setTerrain(terrain: Terrain): void;
  x(): number;
  y(): number;
  yields(player: Player | null): Yield[];
}

export class Tile extends DataObject implements ITile {
  static readonly transient = ['_neighbours', '_ruleRegistry', '_yieldCache'];
  private _map: World;
  private _neighbours: Tile[] = [];
  private _ruleRegistry: RuleRegistry;
  private _terrain: Terrain;
  private _x: number;
  private _y: number;
  private _yieldCache: IYieldCache = new Map();

  constructor(
    x: number,
    y: number,
    terrain: Terrain,
    map: World,
    ruleRegistry: RuleRegistry = ruleRegistryInstance
  ) {
    super();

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
  cachedYields(player: Player | null = null): Yield[] | undefined {
    return this._yieldCache.get(player);
  }

  clearYieldCache(player: Player | null = null): void {
    this._yieldCache.delete(player);
  }

  /**
   * The tiles sharing an edge with this one, in the order of
   * `getAdjacentDirections`. At an edge of a world that does not wrap there
   * are fewer: a direction with no tile in it is left out.
   */
  getAdjacent(): Tile[] {
    return this.existing(this.getAdjacentDirections());
  }

  /**
   * The world's edge directions, as a new array each call: a caller may sort
   * or splice what it gets.
   *
   * Typed as the square grid's until the consumers that name these types move
   * to the topology's own.
   */
  getAdjacentDirections(): IAdjacentTiles[] {
    return this._map.topology().edgeDirections().slice() as IAdjacentTiles[];
  }

  /**
   * The tile next to this one in `direction`.
   *
   * At an edge of a world that does not wrap there may be none, and asking
   * for it throws `World#get`'s `RangeError`: ask `neighbour` instead, which
   * answers `null`, wherever the world may have edges.
   */
  getNeighbour(direction: INeighbouringTiles): Tile {
    const offset = this._map.topology().offset(direction, this._x, this._y);

    return this._map.get(this._x + offset[0], this._y + offset[1]);
  }

  /**
   * The world's directions, as a new array each call: a caller may sort or
   * splice what it gets.
   */
  getNeighbouringDirections(): INeighbouringTiles[] {
    return this._map.topology().directions().slice() as INeighbouringTiles[];
  }

  /**
   * Every tile next to this one, in the order of `getNeighbouringDirections`.
   * At an edge of a world that does not wrap there are fewer: a direction
   * with no tile in it is left out.
   */
  getNeighbours(): Tile[] {
    if (!this._neighbours.length) {
      this._neighbours = this.existing(this.getNeighbouringDirections());
    }

    return this._neighbours;
  }

  getSurroundingArea(radius: number = 2): Tileset {
    return Tileset.fromSurrounding(this, radius);
  }

  /**
   * The distance to `tile`, measured the short way round a wrapping world, as
   * the world's topology measures it. `SquareTopology.distance` has the history.
   */
  distanceFrom(tile: Tile): number {
    return this._map.topology().distance(this._x, this._y, tile.x(), tile.y());
  }

  isCoast(): boolean {
    const tile = this;

    return (
      (tile.isWater() &&
        tile.getNeighbours().some((tile: Tile): boolean => tile.isLand())) ||
      (tile.isLand() &&
        tile.getNeighbours().some((tile: Tile): boolean => tile.isWater()))
    );
  }

  isLand(): boolean {
    return this._terrain instanceof Land;
  }

  isNeighbourOf(otherTile: Tile): boolean {
    return this.getNeighbours().includes(otherTile);
  }

  isWater(): boolean {
    return this._terrain instanceof Water;
  }

  map(): World {
    return this._map;
  }

  /**
   * The tile next to this one in `direction`, or `null` when that is off an
   * edge of a world that does not wrap: `getNeighbour` for a world that may
   * have edges. Never `null` in a world that wraps both ways.
   */
  neighbour(direction: INeighbouringTiles): Tile | null {
    const map = this._map,
      offset = map.topology().offset(direction, this._x, this._y);

    // A world from a copy of this package that predates edges has no
    // `tileAt`, and wraps both ways, so its `get` always finds a tile.
    if (typeof map.tileAt !== 'function') {
      return map.get(this._x + offset[0], this._y + offset[1]);
    }

    return map.tileAt(this._x + offset[0], this._y + offset[1]);
  }

  score(
    player: Player | null = null,
    values: IYieldMap[] = [[Yield, 3]]
  ): number {
    const yields = this.yields(player);

    return yields
      .map((tileYield: Yield): number => {
        const [value]: IYieldMap[] = values.filter(
            ([YieldType]: IYieldMap): boolean => tileYield instanceof YieldType
          ),
          weight: number = value ? value[1] || 1 : 0;

        return tileYield.value() * weight;
      })
      .reduce((total: number, value: number): number => total + value, 0);
  }

  terrain(): Terrain {
    return this._terrain;
  }

  /**
   * Gives the tile `terrain`, then processes `TerrainChanged` with the terrain
   * it had. Setting the terrain it already has does nothing.
   */
  setTerrain(terrain: Terrain): void {
    const from = this._terrain;

    if (terrain === from) {
      return;
    }

    this._terrain = terrain;

    this._ruleRegistry.process(TerrainChanged, this, from, terrain);
  }

  x(): number {
    return this._x;
  }

  y(): number {
    return this._y;
  }

  /** The tiles in `directions`, in that order, without those off an edge. */
  private existing(directions: INeighbouringTiles[]): Tile[] {
    const tiles: Tile[] = [];

    for (const direction of directions) {
      const tile = this.neighbour(direction);

      if (tile !== null) {
        tiles.push(tile);
      }
    }

    return tiles;
  }

  yields(player: Player | null = null): Yield[] {
    if (!this._yieldCache.has(player)) {
      const tileYields = this._ruleRegistry
        .process(YieldRule, this, player)
        .flat();

      this._ruleRegistry
        .process(YieldModifier, this, player, tileYields)
        .flat();

      this._yieldCache.set(player, tileYields);
    }

    return this._yieldCache.get(player)!;
  }
}

export default Tile;
