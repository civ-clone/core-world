"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Shaped = void 0;
const Rule_1 = require("@civ-clone/core-rule/Rule");
/**
 * The world's land is finished: its tiles are made and its land masses are registered. What belongs to the land, such
 *  as rivers or natural wonders, goes on it now, before anyone is placed. Processed once, by `World.build()`,
 *  immediately before `Built`, so seating players and placing huts (`Built` rules) see the land as these rules leave
 *  it, whatever order the packages registering them were registered in.
 */
class Shaped extends Rule_1.default {
}
exports.Shaped = Shaped;
exports.default = Shaped;
//# sourceMappingURL=Shaped.js.map