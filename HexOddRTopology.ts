import { ITopology } from './Topology';

export type HexDirection = 'ne' | 'e' | 'se' | 'sw' | 'w' | 'nw';

type Offset = readonly [number, number];

const directions: readonly HexDirection[] = Object.freeze([
    'ne',
    'e',
    'se',
    'sw',
    'w',
    'nw',
  ] as HexDirection[]),
  offset = (dx: number, dy: number): Offset =>
    Object.freeze<[number, number]>([dx, dy]),
  east = offset(1, 0),
  west = offset(-1, 0),
  // An even row sits half a hex to the left of the odd rows either side of it,
  // so its diagonal neighbours are at its own column and the one to the left.
  evenNorthEast = offset(0, -1),
  evenSouthEast = offset(0, 1),
  evenSouthWest = offset(-1, 1),
  evenNorthWest = offset(-1, -1),
  // An odd row sits half a hex to the right: its own column and the one to
  // the right. The odd row's north-west is the even row's north-east, and so
  // on, so those tuples are shared.
  oddNorthEast = offset(1, -1),
  oddSouthEast = offset(1, 1),
  oddSouthWest = evenSouthEast,
  oddNorthWest = evenNorthEast,
  // The order `area` walks each ring in: starting at the ring's corner due
  // east of the centre, round clockwise (as drawn, with `y` growing down).
  ringWalk: readonly HexDirection[] = Object.freeze([
    'sw',
    'w',
    'nw',
    'ne',
    'e',
    'se',
  ] as HexDirection[]);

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
 * The shortest of `delta`, `delta - size` and `delta + size`, as a magnitude:
 * how far apart two coordinates are on one wrapping axis, going straight there
 * or off one edge and back on the other. Written out, without `Math.abs` or an
 * array, for the reason `SquareTopology`'s `shortestOnAxis` gives.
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
 * Pointy-topped hexagons, stored as offset rows with every odd row shifted half
 * a hex to the right ("odd-r"). Storage is still a `width × height` rectangle,
 * so `coordsToIndex`, `World.get` and the `x, y` in saved games mean what they
 * always have; only which tiles neighbour which changes.
 *
 * Each tile has six neighbours, all sharing an edge. The world is an east–west
 * cylinder unless `wrapX` is `false`: `x` wraps by default. `y` wraps as well
 * when `wrapY` is set, which needs an even `height` so that the rows either
 * side of the seam keep the parity the offsets depend on; by default it is set
 * exactly when `height` is even. Off an edge that does not wrap there is
 * nothing: `neighbour` returns `null`, `area` leaves those tiles out, and
 * distances are measured the direct way only.
 */
export class HexOddRTopology implements ITopology<HexDirection> {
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
   * Every tile within `radius` hex steps of (`x`, `y`), as rings outward from
   * the centre: ring 0 is the centre itself, so it is always first, then each
   * ring of `6 * ring` tiles is walked clockwise (as drawn, `y` growing down)
   * starting from its corner due east of the centre, `ring` steps in the `e`
   * direction. That is 7 tiles at radius 1 and 19 at radius 2.
   *
   * Coordinates are wrapped into range as `neighbour` wraps them. A tile that
   * falls off an edge that does not wrap is left out, so an area near a pole,
   * or near the side of a world that does not wrap east to west, has fewer
   * tiles. On an axis that wraps, a world narrower or shorter than the area
   * repeats tiles rather than dropping them, as `SquareTopology.area` does.
   */
  area(x: number, y: number, radius: number): [number, number][] {
    const pairs: [number, number][] = [];

    this.pushTile(pairs, x, y);

    for (let ring = 1; ring <= radius; ring++) {
      // The walk stays in unwrapped coordinates, so every step takes its
      // offset from the parity of the row it is really on. Wrapping only
      // happens as a tile is recorded, and with `wrapY` the height is even,
      // so the parity survives the vertical wrap too.
      let ringX = x,
        ringY = y;

      for (let step = 0; step < ring; step++) {
        const [dx, dy] = this.offset('e', ringX, ringY);

        ringX += dx;
        ringY += dy;
      }

      for (let side = 0; side < 6; side++) {
        const direction = ringWalk[side];

        for (let step = 0; step < ring; step++) {
          this.pushTile(pairs, ringX, ringY);

          const [dx, dy] = this.offset(direction, ringX, ringY);

          ringX += dx;
          ringY += dy;
        }
      }
    }

    return pairs;
  }

  /** `ne e se sw w nw`. */
  directions(): readonly HexDirection[] {
    return directions;
  }

  /**
   * Whole hex steps between the two tiles, the short way round any wrap: the
   * fewest moves between neighbours it takes to get from one to the other.
   * Steps rather than the straight line between the hexes' centres, because
   * the rules compare distance with whole-tile thresholds and the path finder
   * wants an estimate that never overstates the steps left.
   *
   * The textbook formula converts to axial coordinates (`q = x - (y - (y & 1))
   * / 2`) and takes `(|Δq| + |Δr| + |Δq + Δr|) / 2`, and wrapping would mean
   * taking the smallest of that over the three horizontal candidates, times
   * the three vertical ones when `y` wraps. Axial `q` and `r` are not
   * independent, so that minimum cannot be split by axis.
   *
   * Measuring across in half-hexes instead (`2 * x` plus one on an odd row,
   * so `dx` is the gap between the centres in half-hex widths) gives an
   * equivalent formula in which the axes do split: `dy` rows plus however far
   * `dx` reaches beyond the `dy` half-hexes those rows cover diagonally,
   * `dy + max(0, (dx - dy) / 2)`. That grows with both `dx` and `dy`, and a
   * wrap changes only one of them each (a vertical wrap moves an even number
   * of rows, so it keeps every column where it was), so the shortest of the
   * nine is the shortest `dx` paired with the shortest `dy`, as in
   * `SquareTopology.distance`. Nothing is allocated. The tests check it
   * against the axial formula over every candidate and against a
   * breadth-first search over `neighbour`.
   *
   * An axis that does not wrap has only the direct way, so its `dx` or `dy`
   * is taken as it is.
   */
  distance(x1: number, y1: number, x2: number, y2: number): number {
    const directX = 2 * (x1 - x2) + (y1 & 1) - (y2 & 1),
      dx = this._wrapX
        ? shortestOnAxis(directX, 2 * this._width)
        : directX < 0
        ? -directX
        : directX,
      dy = this._wrapY
        ? shortestOnAxis(y1 - y2, this._height)
        : y1 - y2 < 0
        ? y2 - y1
        : y1 - y2;

    return dx > dy ? dy + (dx - dy) / 2 : dy;
  }

  /** `ne e se sw w nw`: every neighbour of a hex shares an edge with it. */
  edgeDirections(): readonly HexDirection[] {
    return directions;
  }

  /** `'hex-odd-r'`. */
  id(): 'hex-odd-r' {
    return 'hex-odd-r';
  }

  /**
   * Always `null`. A hex has six neighbours, so there are no axes in which
   * they are a square grid's eight king's moves. Axial (`Δq`, `Δr`) exist,
   * but a rule written for the square grid would misread them: the longer
   * axis plus half the shorter makes axial (`1`, `1`) 1 and (`2`, `-2`) 3,
   * where both are two hex steps away. `steps` and `distance` already mean
   * the right thing here.
   */
  logicalDelta(x1: number, y1: number, x2: number, y2: number): null {
    return null;
  }

  /** `null` off an edge that does not wrap. */
  neighbour(
    x: number,
    y: number,
    direction: HexDirection
  ): [number, number] | null {
    const [dx, dy] = this.offset(direction, x, y),
      neighbourX = x + dx,
      neighbourY = y + dy;

    if (
      (!this._wrapX && (neighbourX < 0 || neighbourX >= this._width)) ||
      (!this._wrapY && (neighbourY < 0 || neighbourY >= this._height))
    ) {
      return null;
    }

    return [wrap(neighbourX, this._width), wrap(neighbourY, this._height)];
  }

  /**
   * A `switch` over shared, frozen tuples, picking the even- or odd-row step
   * for the diagonals. `x` is unused.
   */
  offset(direction: HexDirection, x: number, y: number): Offset {
    switch (direction) {
      case 'ne':
        return y & 1 ? oddNorthEast : evenNorthEast;
      case 'e':
        return east;
      case 'se':
        return y & 1 ? oddSouthEast : evenSouthEast;
      case 'sw':
        return y & 1 ? oddSouthWest : evenSouthWest;
      case 'w':
        return west;
      case 'nw':
        return y & 1 ? oddNorthWest : evenNorthWest;
    }

    throw new Error(`HexOddRTopology: '${direction}' is not a direction.`);
  }

  /**
   * The same as `distance`, which on a hexagonal grid is already the fewest
   * steps between the two tiles.
   */
  steps(x1: number, y1: number, x2: number, y2: number): number {
    return this.distance(x1, y1, x2, y2);
  }

  /**
   * Any whole width and height of at least one, except an odd height when `y`
   * wraps: the rows either side of the seam would have the same parity, so
   * their diagonal neighbours would not line up.
   */
  validate(width: number, height: number): void {
    if (
      !(
        Number.isInteger(width) &&
        width >= 1 &&
        Number.isInteger(height) &&
        height >= 1
      )
    ) {
      throw new Error(
        `HexOddRTopology: cannot make a ${width}x${height} world: the width and height must be whole numbers of at least 1.`
      );
    }

    if (this._wrapY && height % 2 !== 0) {
      throw new Error(
        `HexOddRTopology: cannot make a ${width}x${height} world that wraps vertically: the height must be even.`
      );
    }
  }

  wrapsX(): boolean {
    return this._wrapX;
  }

  wrapsY(): boolean {
    return this._wrapY;
  }

  private pushTile(pairs: [number, number][], x: number, y: number): void {
    if (
      (!this._wrapX && (x < 0 || x >= this._width)) ||
      (!this._wrapY && (y < 0 || y >= this._height))
    ) {
      return;
    }

    pairs.push([wrap(x, this._width), wrap(y, this._height)]);
  }
}

export default HexOddRTopology;
