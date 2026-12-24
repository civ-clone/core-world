import { ITopology, TopologyId, TopologyWrap } from './Topology';
import HexOddRTopology from './HexOddRTopology';
import SquareTopology from './SquareTopology';
import StaggeredIsoTopology from './StaggeredIsoTopology';

export type { TopologyId, TopologyWrap } from './Topology';

type Builder = (
  width: number,
  height: number,
  wrapY: boolean,
  wrapX: boolean
) => ITopology;

// Every grid is told outright whether it wraps on each axis. The staggered
// and hexagonal grids would otherwise decide north to south for themselves
// from the height; told to wrap, they refuse an odd height (which cannot wrap
// on these grids) instead of quietly making a world that does not.
const builders: {
  [id in TopologyId]: Builder;
} = {
  square: (width, height, wrapY, wrapX): ITopology =>
    new SquareTopology(width, height, wrapY, wrapX),
  'staggered-iso': (width, height, wrapY, wrapX): ITopology =>
    new StaggeredIsoTopology(width, height, wrapY, wrapX),
  'hex-odd-r': (width, height, wrapY, wrapX): ITopology =>
    new HexOddRTopology(width, height, wrapY, wrapX),
};

/** Every topology id `createTopology` knows, square first. */
export const topologyIds: readonly TopologyId[] = Object.freeze([
  'square',
  'staggered-iso',
  'hex-odd-r',
] as TopologyId[]);

/**
 * The topology `id` names, for a world `width` tiles wide and `height` tall.
 *
 * `wrap` says which axes wrap: `x` for east to west and `y` for north to
 * south. Either that is left out wraps, so with no `wrap` at all the world
 * wraps both ways, as every world did before a world could have edges.
 *
 * Throws an `Error` for an id it does not know (a saved game is the usual
 * source of one), and the topology's own `validate` error for dimensions it
 * cannot make a world of: any size of at least 1 by 1 for `square`, and an
 * even height as well for `staggered-iso` and `hex-odd-r` when they wrap north
 * to south.
 *
 * Pure: it reads nothing but its arguments, so the UI can use it as well.
 */
export const createTopology = (
  id: string,
  width: number,
  height: number,
  wrap: TopologyWrap = {}
): ITopology => {
  if (!Object.prototype.hasOwnProperty.call(builders, id)) {
    throw new Error(
      `createTopology: unknown topology '${id}': expected one of ${topologyIds
        .map((knownId) => `'${knownId}'`)
        .join(', ')}.`
    );
  }

  const topology = builders[id as TopologyId](
    width,
    height,
    wrap.y ?? true,
    wrap.x ?? true
  );

  // The staggered and hexagonal grids validate as they are built; the square
  // grid does not, so check here and every id is checked the same way.
  topology.validate(width, height);

  return topology;
};

export default createTopology;
