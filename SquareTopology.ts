import { ITopology } from './Topology';

export type SquareEdgeDirection = 'n' | 'e' | 's' | 'w';
export type SquareDirection = SquareEdgeDirection | 'ne' | 'se' | 'sw' | 'nw';

type Offset = readonly [number, number];

const directions: readonly SquareDirection[] = Object.freeze([
    'n',
    'ne',
    'e',
    'se',
    's',
    'sw',
    'w',
    'nw',
  ] as SquareDirection[]),
  edgeDirections: readonly SquareEdgeDirection[] = Object.freeze([
    'n',
    'e',
    's',
    'w',
  ] as SquareEdgeDirection[]),
  offset = (dx: number, dy: number): Offset =>
    Object.freeze<[number, number]>([dx, dy]),
  north = offset(0, -1),
  northEast = offset(1, -1),
  east = offset(1, 0),
  southEast = offset(1, 1),
  south = offset(0, 1),
  southWest = offset(-1, 1),
  west = offset(-1, 0),
  northWest = offset(-1, -1);

/**
 * Bring a coordinate back into `0 .. size - 1` on a wrapping axis, the same way
 * `core-world-generator`'s `coordsToIndex` does, so a coordinate from here and
 * the one `World.get` would have wrapped itself always name the same tile.
 */
const wrap = (value: number, size: number): number => {
  while (value < 0) {
    value += size;
  }

  return value % size;
};

/**
 * How far apart two coordinates are on one wrapping axis.
 *
 * The world joins to itself, so a tile near the left edge is close to one near
 * the right edge. There are three ways to measure that — going straight there,
 * or off one edge and back on the other — and the shortest wins.
 *
 * Written out rather than `Math.min(...[…].map(Math.abs))` because `distance`
 * is called a few million times in a game: see the note there.
 * `delta < 0 ? -delta : delta` for the same reason — it is `Math.abs` without
 * the call.
 */
const shortestOnAxis = (delta: number, size: number): number => {
  const direct = delta < 0 ? -delta : delta,
    under = delta - size < 0 ? size - delta : delta - size,
    over = delta + size < 0 ? -delta - size : delta + size;

  return direct < under
    ? direct < over
      ? direct
      : over
    : under < over
    ? under
    : over;
};

/**
 * The shortest of `delta`, `delta - size` and `delta + size`, with its sign:
 * `shortestOnAxis` for when the direction matters. A tie, exactly half the
 * world either way, goes to `delta` itself, the way that does not cross the
 * seam.
 */
const shortestSignedOnAxis = (delta: number, size: number): number => {
  const direct = delta < 0 ? -delta : delta,
    under = delta - size < 0 ? size - delta : delta - size,
    over = delta + size < 0 ? -delta - size : delta + size;

  if (direct <= under && direct <= over) {
    return delta;
  }

  return under <= over ? delta - size : delta + size;
};

/**
 * The square grid: eight neighbours, four of them sharing an edge.
 *
 * Both axes wrap unless told otherwise, so the world is a torus, as every
 * world was before a world could have edges. `wrapY` is whether it wraps north
 * to south and `wrapX` whether it wraps east to west, in the order the other
 * grids take them. Off an edge that does not wrap there is nothing:
 * `neighbour` returns `null`, `area` leaves those tiles out, and distances are
 * measured the direct way only.
 */
export class SquareTopology implements ITopology<SquareDirection> {
  private _height: number;
  private _width: number;
  private _wrapX: boolean;
  private _wrapY: boolean;

  constructor(
    width: number,
    height: number,
    wrapY: boolean = true,
    wrapX: boolean = true
  ) {
    this._height = height;
    this._width = width;
    this._wrapX = wrapX;
    this._wrapY = wrapY;
  }

  /**
   * The square of side `2 * radius + 1` centred on (`x`, `y`), x-major: every
   * `y` from top to bottom for the leftmost column, then the next column, and
   * so on. Coordinates are wrapped into range. A world narrower or shorter
   * than the square repeats tiles rather than dropping them, on an axis that
   * wraps; columns and rows off an edge that does not wrap are left out.
   *
   * This is the order `Tileset.fromSurrounding` has always produced, and the
   * order a city's fat cross is currently cut from.
   */
  area(x: number, y: number, radius: number): [number, number][] {
    const pairs: [number, number][] = [];

    for (let areaX: number = x - radius; areaX <= x + radius; areaX++) {
      if (!this._wrapX && (areaX < 0 || areaX >= this._width)) {
        continue;
      }

      for (let areaY: number = y - radius; areaY <= y + radius; areaY++) {
        if (!this._wrapY && (areaY < 0 || areaY >= this._height)) {
          continue;
        }

        pairs.push([wrap(areaX, this._width), wrap(areaY, this._height)]);
      }
    }

    return pairs;
  }

  /** `n ne e se s sw w nw`. */
  directions(): readonly SquareDirection[] {
    return directions;
  }

  /**
   * Straight-line distance, measured the short way round a wrapping world.
   *
   * This used to build all nine ways the two tiles could be separated — three
   * horizontal wraps times three vertical ones — call `Math.hypot` on each,
   * sort the results and take the first. That is a fair description of the
   * problem and a poor way to compute it: per call it allocated nine pairs and
   * nine results, sorted them, and threw eight away. The path finder sorts a
   * tile's neighbours by distance and the AI sorts candidate tiles the same
   * way, so it was 11.4% of a 150-turn headless run — the largest single frame
   * in the profile once rule dispatch was fixed.
   *
   * The nine were never independent. `hypot(a, b)` grows with both arguments,
   * and each horizontal candidate depends only on the horizontal wrap and each
   * vertical one only on the vertical wrap, so the shortest of the nine is
   * just the shortest horizontal paired with the shortest vertical. Three plus
   * three comparisons, one `hypot`, nothing allocated.
   *
   * Still `Math.hypot`, and not `Math.sqrt(x * x + y * y)`, though the latter
   * measured 20% quicker again. `hypot` is more carefully rounded, so the two
   * disagree in the last bit for about a third of all tile pairs, and this
   * feeds comparisons — the path finder sorts by it, the AI sorts by it, and
   * one of those sorts decides where a unit goes. 20% of the cheap version of
   * a call that is no longer hot is not worth a result that differs from the
   * one every saved game was produced with. Both are ~37x quicker than the
   * nine.
   *
   * Checked exhaustively against the old implementation over five map sizes
   * and 82,110 tile pairs: bit-identical for every one. (This was
   * `Tile.distanceFrom` until the grid's geometry moved behind `ITopology`;
   * that move was checked the same way.)
   *
   * An axis that does not wrap has only the direct way, so its gap is taken
   * as it is.
   */
  distance(x1: number, y1: number, x2: number, y2: number): number {
    return Math.hypot(
      this._wrapX
        ? shortestOnAxis(x1 - x2, this._width)
        : x1 < x2
        ? x2 - x1
        : x1 - x2,
      this._wrapY
        ? shortestOnAxis(y1 - y2, this._height)
        : y1 < y2
        ? y2 - y1
        : y1 - y2
    );
  }

  /** `n e s w`. */
  edgeDirections(): readonly SquareEdgeDirection[] {
    return edgeDirections;
  }

  /** `'square'`. */
  id(): 'square' {
    return 'square';
  }

  /**
   * `x` and `y` are already the logical axes: each the shortest signed gap on
   * its own axis, as `distance` takes them, and the direct gap on an axis that
   * does not wrap.
   */
  logicalDelta(
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): [number, number] {
    return [
      this._wrapX ? shortestSignedOnAxis(x2 - x1, this._width) : x2 - x1,
      this._wrapY ? shortestSignedOnAxis(y2 - y1, this._height) : y2 - y1,
    ];
  }

  /** `null` off an edge that does not wrap; never `null` when both axes do. */
  neighbour(
    x: number,
    y: number,
    direction: SquareDirection
  ): [number, number] | null {
    const [dx, dy] = this.offset(direction, x, y),
      column = x + dx,
      row = y + dy;

    if (
      (!this._wrapX && (column < 0 || column >= this._width)) ||
      (!this._wrapY && (row < 0 || row >= this._height))
    ) {
      return null;
    }

    return [wrap(column, this._width), wrap(row, this._height)];
  }

  /**
   * A `switch` over shared, frozen tuples: the same handful of comparisons the
   * `if` chain in `Tile.getNeighbour` used to make, and nothing allocated.
   * `x` and `y` are unused — every row of a square grid steps the same way.
   */
  offset(direction: SquareDirection, x: number, y: number): Offset {
    switch (direction) {
      case 'n':
        return north;
      case 'ne':
        return northEast;
      case 'e':
        return east;
      case 'se':
        return southEast;
      case 's':
        return south;
      case 'sw':
        return southWest;
      case 'w':
        return west;
      case 'nw':
        return northWest;
    }

    throw new Error(`SquareTopology: '${direction}' is not a direction.`);
  }

  /**
   * King's moves: diagonals count as one, so this is the larger of the two
   * axes' gaps (the Chebyshev distance), each measured the short way round as
   * `distance` measures it. The larger of two values grows with both, so, as
   * there, the shortest of the nine ways round is the shortest horizontal
   * paired with the shortest vertical, and nothing is allocated. An axis that
   * does not wrap has only the direct way.
   */
  steps(x1: number, y1: number, x2: number, y2: number): number {
    const deltaX = this._wrapX
        ? shortestOnAxis(x1 - x2, this._width)
        : x1 < x2
        ? x2 - x1
        : x1 - x2,
      deltaY = this._wrapY
        ? shortestOnAxis(y1 - y2, this._height)
        : y1 < y2
        ? y2 - y1
        : y1 - y2;

    return deltaX > deltaY ? deltaX : deltaY;
  }

  /** Any whole width and height of at least one. */
  validate(width: number, height: number): void {
    if (
      Number.isInteger(width) &&
      width >= 1 &&
      Number.isInteger(height) &&
      height >= 1
    ) {
      return;
    }

    throw new Error(
      `SquareTopology: cannot make a ${width}x${height} world: the width and height must be whole numbers of at least 1.`
    );
  }

  wrapsX(): boolean {
    return this._wrapX;
  }

  wrapsY(): boolean {
    return this._wrapY;
  }
}

export default SquareTopology;
