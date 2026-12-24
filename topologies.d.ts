import { ITopology, TopologyId, TopologyWrap } from './Topology';
export type { TopologyId, TopologyWrap } from './Topology';
/** Every topology id `createTopology` knows, square first. */
export declare const topologyIds: readonly TopologyId[];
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
export declare const createTopology: (id: string, width: number, height: number, wrap?: TopologyWrap) => ITopology;
export default createTopology;
