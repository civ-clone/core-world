import { ITopology, TopologyId } from '../Topology';
import { createHash } from 'crypto';
import { createTopology, topologyIds } from '../topologies';
import FillGenerator from './lib/FillGenerator';
import HexOddRTopology from '../HexOddRTopology';
import { Land } from '@civ-clone/core-terrain/Types';
import LandMassRegistry from '../LandMassRegistry';
import RuleRegistry from '@civ-clone/core-rule/RuleRegistry';
import SquareTopology from '../SquareTopology';
import StaggeredIsoTopology from '../StaggeredIsoTopology';
import Tile from '../Tile';
import World from '../World';
import { expect } from 'chai';

// What a world that wraps both ways answers, pinned: each hash below was
//  made on `master` at 0.1.27, before a world could have edges, by this file
//  as it stands. A change that moves one has changed how every existing game
//  finds its neighbours, measures its distances or lays out its cities, so
//  it must be meant, and say so, before a hash here is replaced.
const golden: { [id in TopologyId]: { topology: string; world: string } } = {
  square: {
    topology:
      'a876c89c64c5e7691d5c3ca7cfa6fbb89f6c89f6cf38c7a9b176f2e3d99186b6',
    world: '6bc6df954ada6c967e9f463001792cb3afb5dff760b17de03db12093d01c6368',
  },
  'staggered-iso': {
    topology:
      '8c6e424d8f9f0ae616ac733f1ca44f2ace2434a01ce31bcdc77ce45d9e9304e5',
    world: '5d9b2c20a5311d269a912cfc34c0c2fe2706238ac73db5aa88ae9aa868229384',
  },
  'hex-odd-r': {
    topology:
      'fbd8611a5ea83c67c7b10adf5c02c0da60213d4eea66678e76be4606fdda2545',
    world: 'afca94798388d9f7ee4b4e1bf828a83b2d3710aaff529cacedf2475872069786',
  },
};

// `[width, height]`: one and two wide, where a tile is its own neighbour,
//  and wider than tall and taller than wide. Even heights, which every grid
//  can wrap.
const sizes: [number, number][] = [
  [1, 2],
  [2, 2],
  [3, 4],
  [5, 6],
  [8, 6],
];

const hash = (value: unknown): string =>
  createHash('sha256')
    .update(
      // `-0` and `0` are the same to JSON, and not to a caller.
      JSON.stringify(value, (key: string, item: unknown): unknown =>
        Object.is(item, -0) ? '-0' : item
      )
    )
    .digest('hex');

// Everything a topology answers for every tile, and every pair of tiles.
const answers = (
  topology: ITopology,
  width: number,
  height: number
): unknown => {
  const result = {
    wraps: [topology.wrapsX(), topology.wrapsY()],
    neighbours: [] as unknown[],
    areas: [] as unknown[],
    distances: [] as unknown[],
    steps: [] as unknown[],
    deltas: [] as unknown[],
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      topology.directions().forEach((direction: string): void => {
        result.neighbours.push(
          topology.neighbour(x, y, direction),
          topology.offset(direction, x, y)
        );
      });

      for (let radius = 0; radius <= 3; radius++) {
        result.areas.push(topology.area(x, y, radius));
      }

      for (let toY = 0; toY < height; toY++) {
        for (let toX = 0; toX < width; toX++) {
          result.distances.push(topology.distance(x, y, toX, toY));
          result.steps.push(topology.steps(x, y, toX, toY));
          result.deltas.push(topology.logicalDelta(x, y, toX, toY));
        }
      }
    }
  }

  return result;
};

const built: { [id in TopologyId]: (w: number, h: number) => ITopology } = {
  square: (width, height) => new SquareTopology(width, height),
  'staggered-iso': (width, height) => new StaggeredIsoTopology(width, height),
  'hex-odd-r': (width, height) => new HexOddRTopology(width, height),
};

describe('a world that wraps both ways, as it always has', (): void => {
  topologyIds.forEach((id: TopologyId): void => {
    it(`should answer as ever for neighbours, areas, distances, steps and logical deltas (${id})`, (): void => {
      expect(
        hash(
          sizes.map(([width, height]) => [
            answers(createTopology(id, width, height), width, height),
            // Built directly, with nothing said about wrapping.
            answers(built[id](width, height), width, height),
          ])
        )
      ).to.equal(golden[id].topology);
    });

    it(`should find the same tiles, in and out of range, and give each the same neighbours and surroundings (${id})`, async (): Promise<void> => {
      const at = (tile: Tile): [number, number] => [tile.x(), tile.y()],
        worlds: unknown[] = [];

      for (const [width, height] of sizes) {
        const world = await new World(
            new FillGenerator(height, width, Land, { topologyId: id }),
            new RuleRegistry(),
            new LandMassRegistry()
          ).build(),
          found: unknown[] = [],
          tiles: unknown[] = [];

        for (let y = -2 * height; y < 3 * height; y++) {
          for (let x = -2 * width; x < 3 * width; x++) {
            found.push(at(world.get(x, y)));
          }
        }

        world.entries().forEach((tile: Tile): void => {
          tiles.push(
            tile.getNeighbours().map(at),
            tile.getAdjacent().map(at),
            tile
              .getNeighbouringDirections()
              .map((direction) => at(tile.getNeighbour(direction))),
            tile.getSurroundingArea(1).entries().map(at),
            tile.getSurroundingArea(2).entries().map(at),
            world.entries().map((other: Tile) => tile.distanceFrom(other)),
            tile.isCoast()
          );
        });

        worlds.push([world.topologyId(), found, tiles]);
      }

      expect(hash(worlds)).to.equal(golden[id].world);
    });
  });
});
