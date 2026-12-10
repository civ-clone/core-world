import Rule from '@civ-clone/core-rule/Rule';
import World from '../World';
type ShapedArgs = [World];
/**
 * The world's land is finished: its tiles are made and its land masses are registered. What belongs to the land, such
 *  as rivers or natural wonders, goes on it now, before anyone is placed. Processed once, by `World.build()`,
 *  immediately before `Built`, so seating players and placing huts (`Built` rules) see the land as these rules leave
 *  it, whatever order the packages registering them were registered in.
 */
export declare class Shaped extends Rule<ShapedArgs, void> {
}
export default Shaped;
