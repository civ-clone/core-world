import { ITopology } from './Topology';

export type StaggeredIsoEdgeDirection = 'ne' | 'se' | 'sw' | 'nw';
export type StaggeredIsoDirection =
  | StaggeredIsoEdgeDirection
  | 'n'
  | 'e'
  | 's'
  | 'w';

type Offset = readonly [number, number];

const directions: readonly StaggeredIsoDirection[] = Object.freeze([
    'n',
    'ne',
    'e',
    'se',
    's',
    'sw',
    'w',
    'nw',
  ] as StaggeredIsoDirection[]),
  edgeDirections: readonly StaggeredIsoEdgeDirection[] = Object.freeze([
    'ne',
    'se',
    'sw',
    'nw',
  ] as StaggeredIsoEdgeDirection[]),
  offset = (dx: number, dy: number): Offset =>
    Object.freeze<[number, number]>([dx, dy]),
  // The four corner neighbours step the same way from every row.
  north = offset(0, -2),
  east = offset(1, 0),
  south = offset(0, 2),
  west = offset(-1, 0),
  // The four edge neighbours are on the rows above and below, and which
  // columns those are depends on whether this row is shifted: an even row's
  // `ne` is an odd row's `nw`, and so on. Each step is shared by both rows'
  // tables.
  upLeft = offset(-1, -1),
  up = offset(0, -1),
  upRight = offset(1, -1),
  downLeft = offset(-1, 1),
  down = offset(0, 1),
  downRight = offset(1, 1);

/**
 * Bring a coordinate back into `0 .. size - 1` on a wrapping axis, the same way
 * `core-world-generator`'s `coordsToIndex` does. (A copy of `SquareTopology`'s,
 * which is not exported.)
 */
const wrap = (value: number, size: number): number => {
  while (value < 0) {
    value += size;
  }

  return value % size;
};

/**
 * The magnitude of the shortest of `delta`, `delta - size` and `delta + size`.
 * (A copy of `SquareTopology`'s, which is not exported; it has the reasons it
 * is written out.)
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
 * A staggered isometric grid, the way Civ2 and Freeciv store one: diamond
 * tiles in rows, every odd row shifted half a tile right, so the world is
 * still a rectangle on screen and still wraps east to west.
 *
 * Storage is `width × height` as for the square grid, but a tile's storage
 * neighbours depend on its row:
 *
 * ```
 * e  (x + 1, y)              w  (x - 1, y)              share a corner
 * n  (x, y - 2)              s  (x, y + 2)              share a corner
 * ne (x + (y & 1), y - 1)    nw (x - 1 + (y & 1), y - 1)  share an edge
 * se (x + (y & 1), y + 1)    sw (x - 1 + (y & 1), y + 1)  share an edge
 * ```
 *
 * Directions are named as they look on screen. The four that share an edge
 * are the diagonals, `ne se sw nw`, which is why anything that wants the tiles
 * sharing an edge must ask for `edgeDirections()` rather than assume `n e s w`.
 *
 * Two coordinate frames make the rest simple:
 *
 * - `d = 2x + (y & 1)` is the tile's column in half-tile steps, so (`d`, `y`)
 *   is where its centre is drawn.
 * - `a = (d + y) / 2` and `b = (y - d) / 2` are its *logical* coordinates. In
 *   (`a`, `b`) this is exactly the square grid turned through 45°: `se` is
 *   `+a`, `sw` is `+b`, `e` is `+a -b`, `s` is `+a +b`, and so on. So
 *   neighbours, areas and distances mean what they mean on the square grid,
 *   and every rule written for it carries over unchanged.
 *
 * The world wraps east to west unless `wrapX` is `false`. It wraps north to
 * south only when its height is even (the default when `wrapY` is not given),
 * because a seam between two rows of the same parity would leave the stagger
 * out of step; `validate` refuses an odd height that is asked to wrap. Off an
 * edge that does not wrap there is nothing: `neighbour` returns `null`, `area`
 * leaves those tiles out, and distances are measured the direct way only.
 *
 * A world that does not wrap east to west is still a `width × height`
 * rectangle of storage, so its left and right edges are staggered as its rows
 * are: an odd row's last tile stands half a tile further east than an even
 * row's.
 */
export class StaggeredIsoTopology implements ITopology<StaggeredIsoDirection> {
  private _height: number;
  private _width: number;
  private _wrapX: boolean;
  private _wrapY: boolean;

  constructor(
    width: number,
    height: number,
    wrapY: boolean = height % 2 === 0,
    wrapX: boolean = true
  ) {
    this._height = height;
    this._width = width;
    this._wrapX = wrapX;
    this._wrapY = wrapY;

    // An odd height asked to wrap north to south has no consistent geometry
    // (row parity cannot line up across the seam), so refuse to exist rather
    // than rely on every caller remembering `validate`.
    this.validate(width, height);
  }

  /**
   * The Chebyshev box of side `2 * radius + 1` in logical coordinates centred
   * on (`x`, `y`) — the square grid's box, so 9 tiles at radius 1 and 25 at
   * radius 2 — on screen a diamond of diamonds.
   *
   * Ordered `a`-major like `SquareTopology.area`, so the same logical tiles
   * come in the same order: `a` outer, `b` inner, each from `-radius` to
   * `+radius`. On screen that is one line of the box at a time, the lines
   * taken from its north-west side to its south-east side and each walked
   * from its north-east end to its south-west end. At radius 1 that is
   * `n nw w ne (centre) sw e se s`.
   *
   * Coordinates are wrapped into range as `neighbour` wraps them. Tiles off
   * an edge that does not wrap are left out, so an area near a pole, or near
   * the side of a world that does not wrap east to west, has fewer tiles. On
   * an axis that wraps, a world narrower or shorter than the box repeats tiles
   * rather than dropping them.
   */
  area(x: number, y: number, radius: number): [number, number][] {
    const pairs: [number, number][] = [],
      d = 2 * x + (y & 1);

    for (let areaA: number = -radius; areaA <= radius; areaA++) {
      for (let areaB: number = -radius; areaB <= radius; areaB++) {
        // Back from logical to storage: `d` moves by `a - b`, the row by
        // `a + b`, and `d` and the row always have the same parity, so the
        // halving is exact.
        const row = y + areaA + areaB,
          column = (d + areaA - areaB - (row & 1)) / 2;

        if (!this._wrapX && (column < 0 || column >= this._width)) {
          continue;
        }

        if (this._wrapY) {
          pairs.push([wrap(column, this._width), wrap(row, this._height)]);

          continue;
        }

        if (row < 0 || row >= this._height) {
          continue;
        }

        pairs.push([wrap(column, this._width), row]);
      }
    }

    return pairs;
  }

  /** `n ne e se s sw w nw`, as they look on screen. */
  directions(): readonly StaggeredIsoDirection[] {
    return directions;
  }

  /**
   * Straight-line distance in logical coordinates, `hypot(Δa, Δb)`, measured
   * the short way round: the same measure, and for tiles away from the seams
   * the same number, as `SquareTopology.distance` over the logical tiles.
   *
   * Wrapping is less tidy than on the square grid in (`a`, `b`): going `width`
   * columns round the world moves `a` by `+width` and `b` by `-width`
   * together, so the shortest horizontal and the shortest vertical cannot be
   * picked one axis at a time there. They can in (`d`, `y`) — the centres'
   * half-tile column and the row. `Δa² + Δb²` is `(Δd² + Δy²) / 2`, wrapping
   * east to west moves only `d` (by `2 * width`), and wrapping north to south
   * (an even height, so parity is kept) moves only `y`. So the shortest of
   * the three horizontal candidates times the three vertical ones is the
   * shortest `Δd` paired with the shortest `Δy`, then turned back into
   * (`Δa`, `Δb`) for the `hypot` — as magnitudes, so possibly swapped and with
   * their signs lost, neither of which `hypot` sees. Nothing allocated, as on
   * the square grid.
   *
   * `Math.hypot` of the logical deltas, not `Math.sqrt` of the half-tile
   * ones, so that the number is bit-identical to the square grid's for the
   * same logical tiles.
   *
   * An axis that does not wrap has only the direct way, so its `Δd` or `Δy`
   * is taken as it is.
   */
  distance(x1: number, y1: number, x2: number, y2: number): number {
    const deltaD = this.columnGap(x1, y1, x2, y2),
      deltaY = this._wrapY
        ? shortestOnAxis(y1 - y2, this._height)
        : y1 < y2
        ? y2 - y1
        : y1 - y2;

    return Math.hypot((deltaD + deltaY) / 2, (deltaY - deltaD) / 2);
  }

  /** `ne se sw nw`: the diagonals are the directions that share an edge. */
  edgeDirections(): readonly StaggeredIsoEdgeDirection[] {
    return edgeDirections;
  }

  /** `'staggered-iso'`. */
  id(): 'staggered-iso' {
    return 'staggered-iso';
  }

  /**
   * The logical (`Δa`, `Δb`), the short way round.
   *
   * As in `distance` and `steps`, the way round is picked in (`d`, `y`), where
   * a wrap moves only one of them: the shortest signed `Δd` and the shortest
   * signed `Δy`. Then `Δa = (Δd + Δy) / 2` and `Δb = (Δy - Δd) / 2`, exact
   * because `Δd` and `Δy` have the same parity. `|Δa|` and `|Δb|` are
   * `(|Δd| + |Δy|) / 2` and `||Δd| - |Δy|| / 2` in some order. `hypot` of
   * them, the larger of them, and the larger plus half the smaller (rounded
   * down) all grow with both `|Δd|` and `|Δy|`, so each is smallest for the
   * shortest `Δd` and `Δy`. The smaller alone does not, and can be smaller
   * another way round.
   *
   * `y` does not wrap unless `wrapsY()`, nor `d` unless `wrapsX()`, so across
   * an edge that does not wrap there is only the direct way.
   */
  logicalDelta(
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): [number, number] {
    const directD = 2 * (x2 - x1) + (y2 & 1) - (y1 & 1),
      deltaD = this._wrapX
        ? shortestSignedOnAxis(directD, 2 * this._width)
        : directD,
      deltaY = this._wrapY
        ? shortestSignedOnAxis(y2 - y1, this._height)
        : y2 - y1;

    return [(deltaD + deltaY) / 2, (deltaY - deltaD) / 2];
  }

  /**
   * Wraps east to west when `wrapsX()` and north to south when `wrapsY()`;
   * `null` off an edge that does not.
   */
  neighbour(
    x: number,
    y: number,
    direction: StaggeredIsoDirection
  ): [number, number] | null {
    const [dx, dy] = this.offset(direction, x, y),
      column = x + dx,
      row = y + dy;

    if (!this._wrapX && (column < 0 || column >= this._width)) {
      return null;
    }

    if (this._wrapY) {
      return [wrap(column, this._width), wrap(row, this._height)];
    }

    if (row < 0 || row >= this._height) {
      return null;
    }

    return [wrap(column, this._width), row];
  }

  /**
   * A `switch` over shared, frozen tuples, as `SquareTopology.offset`; the
   * edge directions pick between the even-row and the odd-row step. `x` is
   * unused.
   */
  offset(direction: StaggeredIsoDirection, x: number, y: number): Offset {
    const odd = (y & 1) === 1;

    switch (direction) {
      case 'n':
        return north;
      case 'ne':
        return odd ? upRight : up;
      case 'e':
        return east;
      case 'se':
        return odd ? downRight : down;
      case 's':
        return south;
      case 'sw':
        return odd ? down : downLeft;
      case 'w':
        return west;
      case 'nw':
        return odd ? up : upLeft;
    }

    throw new Error(`StaggeredIsoTopology: '${direction}' is not a direction.`);
  }

  /**
   * King's moves in logical coordinates, `max(|Δa|, |Δb|)`, the short way
   * round: every one of the eight neighbours is one square-grid step in
   * (`a`, `b`), so this is `SquareTopology.steps` over the logical tiles.
   *
   * The shortest way round is picked in (`d`, `y`), for the reason `distance`
   * gives. There `max(|Δa|, |Δb|)` is `max(|Δd + Δy|, |Δy - Δd|) / 2`, which is
   * `(|Δd| + |Δy|) / 2`: a sum, which grows with both, so the shortest `Δd`
   * and the shortest `Δy` give the fewest steps. `Δd` and `Δy` always have the
   * same parity (a wrap moves `d` by `2 * width` and `y` by an even height),
   * so the halving is exact. Nothing is allocated.
   */
  steps(x1: number, y1: number, x2: number, y2: number): number {
    const deltaD = this.columnGap(x1, y1, x2, y2),
      deltaY = this._wrapY
        ? shortestOnAxis(y1 - y2, this._height)
        : y1 < y2
        ? y2 - y1
        : y1 - y2;

    return (deltaD + deltaY) / 2;
  }

  /**
   * Any whole width and height of at least one, and an even height if the
   * world is to wrap north to south.
   */
  validate(width: number, height: number): void {
    if (
      !Number.isInteger(width) ||
      width < 1 ||
      !Number.isInteger(height) ||
      height < 1
    ) {
      throw new Error(
        `StaggeredIsoTopology: cannot make a ${width}x${height} world: the width and height must be whole numbers of at least 1.`
      );
    }

    if (this._wrapY && height % 2 !== 0) {
      throw new Error(
        `StaggeredIsoTopology: cannot make a ${width}x${height} world that wraps north to south: the height must be even, so that the staggered rows line up across the seam.`
      );
    }
  }

  wrapsX(): boolean {
    return this._wrapX;
  }

  wrapsY(): boolean {
    return this._wrapY;
  }

  /**
   * How far apart two tiles' centres are east to west, in half-tile steps
   * (`|Δd|`): the short way round when the world wraps east to west, and the
   * direct way when it does not.
   */
  private columnGap(x1: number, y1: number, x2: number, y2: number): number {
    const delta = 2 * (x1 - x2) + (y1 & 1) - (y2 & 1);

    if (this._wrapX) {
      return shortestOnAxis(delta, 2 * this._width);
    }

    return delta < 0 ? -delta : delta;
  }
}

export default StaggeredIsoTopology;
