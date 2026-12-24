"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createTopology = exports.topologyIds = void 0;
const HexOddRTopology_1 = require("./HexOddRTopology");
const SquareTopology_1 = require("./SquareTopology");
const StaggeredIsoTopology_1 = require("./StaggeredIsoTopology");
// Every grid is told outright whether it wraps on each axis. The staggered
// and hexagonal grids would otherwise decide north to south for themselves
// from the height; told to wrap, they refuse an odd height (which cannot wrap
// on these grids) instead of quietly making a world that does not.
const builders = {
    square: (width, height, wrapY, wrapX) => new SquareTopology_1.default(width, height, wrapY, wrapX),
    'staggered-iso': (width, height, wrapY, wrapX) => new StaggeredIsoTopology_1.default(width, height, wrapY, wrapX),
    'hex-odd-r': (width, height, wrapY, wrapX) => new HexOddRTopology_1.default(width, height, wrapY, wrapX),
};
/** Every topology id `createTopology` knows, square first. */
exports.topologyIds = Object.freeze([
    'square',
    'staggered-iso',
    'hex-odd-r',
]);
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
const createTopology = (id, width, height, wrap = {}) => {
    var _a, _b;
    if (!Object.prototype.hasOwnProperty.call(builders, id)) {
        throw new Error(`createTopology: unknown topology '${id}': expected one of ${exports.topologyIds
            .map((knownId) => `'${knownId}'`)
            .join(', ')}.`);
    }
    const topology = builders[id](width, height, (_a = wrap.y) !== null && _a !== void 0 ? _a : true, (_b = wrap.x) !== null && _b !== void 0 ? _b : true);
    // The staggered and hexagonal grids validate as they are built; the square
    // grid does not, so check here and every id is checked the same way.
    topology.validate(width, height);
    return topology;
};
exports.createTopology = createTopology;
exports.default = exports.createTopology;
//# sourceMappingURL=topologies.js.map