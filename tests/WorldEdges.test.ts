import { Land, Water } from '@civ-clone/core-terrain/Types';
import { TopologyId, TopologyWrap } from '../Topology';
import { createTopology, topologyIds } from '../topologies';
import FillGenerator from './lib/FillGenerator';
import Generator from '@civ-clone/core-world-generator/Generator';
import LandMassRegistry from '../LandMassRegistry';
import RuleRegistry from '@civ-clone/core-rule/RuleRegistry';
import Terrain from '@civ-clone/core-terrain/Terrain';
import Tile from '../Tile';
import World from '../World';
import WrappingFixedWorldGenerator from './lib/WrappingFixedWorldGenerator';
import { expect } from 'chai';

const width = 7,
  height = 12;

// The generator's own copy of core-world is the published one, which may be
//  from before a world could have edges, so each world here is given its
//  topology from this copy, as a generator's `topology` option allows.
const worldOn = (
  id: TopologyId,
  wrap?: TopologyWrap,
  generator: (options: { [key: string]: any }) => Generator = (options) =>
    new FillGenerator(height, width, Land, options)
): Promise<World> =>
  new World(
    generator({ topology: createTopology(id, width, height, wrap) }),
    new RuleRegistry(),
    new LandMassRegistry()
  ).build();

// As core-save-game's `hydrate` loads a world: a new object of its class,
//  without running the constructor, given only the fields `stateKeys` saves,
//  then `onHydrated`. Plain values go through JSON, as a save carries them.
const load = (world: World, without: string[] = []): World => {
  const fields = world as unknown as { [key: string]: unknown },
    loaded = Object.create(World.prototype) as World;

  world
    .stateKeys()
    .filter((key: string): boolean => !without.includes(key))
    .forEach((key: string): void => {
      const value = fields[key];

      (loaded as unknown as { [key: string]: unknown })[key] =
        value === null || typeof value !== 'object'
          ? JSON.parse(JSON.stringify(value ?? null))
          : value;
    });

  loaded.onHydrated();

  return loaded;
};

const coordinates = (tiles: (Tile | null)[]): ([number, number] | null)[] =>
  tiles.map((tile) => (tile === null ? null : [tile.x(), tile.y()]));

const edged: Required<TopologyWrap>[] = [
  { x: false, y: true },
  { x: true, y: false },
  { x: false, y: false },
];

describe('World with edges', (): void => {
  it('should wrap both ways for a generator that says nothing, as a saved field for each axis', async (): Promise<void> => {
    const world = new World(new Generator(11, 12));

    expect(world.wrapsX()).true;
    expect(world.wrapsY()).true;
    expect(world.topology().wrapsX()).true;
    expect(world.topology().wrapsY()).true;
    expect(world.stateKeys()).to.include('_wrapX');
    expect(world.stateKeys()).to.include('_wrapY');
    expect(World.transient).not.to.include('_wrapX');
    expect(World.transient).not.to.include('_wrapY');
    // Saved, and not sent: a client is sent a `PlayerWorld`, and the keys a
    //  world is sent with are as they were.
    expect(world.keys()).not.to.include('wrapsX');
    expect(world.keys()).not.to.include('wrapsY');
    expect(world.keys()).to.include.members(['height', 'tiles', 'width']);
  });

  it('should take a topology that says nothing of wrapping, from an older copy, to wrap both ways', (): void => {
    const generator = new Generator(4, 4);

    generator.topology = (): any => ({ id: (): string => 'square' });

    const world = new World(generator);

    expect(world.wrapsX()).true;
    expect(world.wrapsY()).true;
  });

  topologyIds.forEach((id: TopologyId): void => {
    describe(id, (): void => {
      edged.forEach((wrap: Required<TopologyWrap>): void => {
        const name = `x ${wrap.x ? 'wrapping' : 'edged'}, y ${
          wrap.y ? 'wrapping' : 'edged'
        }`;

        it(`should take its edges from its generator's topology, and build its own to match (${name})`, async (): Promise<void> => {
          const world = await worldOn(id, wrap),
            topology = world.topology();

          expect(world.wrapsX()).to.equal(wrap.x);
          expect(world.wrapsY()).to.equal(wrap.y);
          expect(world.topologyId()).to.equal(id);
          expect(topology.id()).to.equal(id);
          expect(topology.wrapsX()).to.equal(wrap.x);
          expect(topology.wrapsY()).to.equal(wrap.y);
        });

        it(`should keep its edges through a save and load (${name})`, async (): Promise<void> => {
          const world = await worldOn(id, wrap),
            loaded = load(world);

          expect(loaded.wrapsX()).to.equal(wrap.x);
          expect(loaded.wrapsY()).to.equal(wrap.y);
          expect(loaded.topology()).not.to.equal(world.topology());
          expect(loaded.topology().id()).to.equal(id);
          expect(loaded.topology().wrapsX()).to.equal(wrap.x);
          expect(loaded.topology().wrapsY()).to.equal(wrap.y);

          // And through the next save too.
          expect(load(loaded).wrapsX()).to.equal(wrap.x);
          expect(load(loaded).wrapsY()).to.equal(wrap.y);

          // The loaded world finds its tiles, and stops at its edges, with no
          //  generator at all: a load gives it a plain one that knows nothing
          //  of the edges.
          expect(loaded.get(3, 5)).to.equal(world.get(3, 5));
          expect(loaded.tileAt(-1, -1)).null;
          expect(coordinates(loaded.get(0, 0).getNeighbours())).to.eql(
            coordinates(world.get(0, 0).getNeighbours())
          );
        });

        it(`should have no tile off an edge, and wrap the other axis (${name})`, async (): Promise<void> => {
          const world = await worldOn(id, wrap),
            wrapping = await worldOn(id);

          for (let x = -width; x < 2 * width; x++) {
            for (let y = -height; y < 2 * height; y++) {
              const offX = x < 0 || x >= width,
                offY = y < 0 || y >= height,
                label = `${x},${y}`;

              if ((offX && !wrap.x) || (offY && !wrap.y)) {
                expect(world.tileAt(x, y), label).null;
                expect((): Tile => world.get(x, y), label).to.throw(
                  RangeError,
                  `World#get(${x}, ${y}): there is no tile there: the world is ${width}x${height} and does not wrap ${
                    wrap.x
                      ? 'north to south'
                      : wrap.y
                      ? 'east to west'
                      : 'east to west or north to south'
                  }. Use tileAt for a position that may be off the edge.`
                );

                continue;
              }

              const there = wrapping.get(x, y);

              expect(world.get(x, y).x(), label).to.equal(there.x());
              expect(world.get(x, y).y(), label).to.equal(there.y());
              expect(world.tileAt(x, y), label).to.equal(world.get(x, y));
            }
          }
        });

        it(`should give each tile the neighbours its topology does, leaving out those off an edge (${name})`, async (): Promise<void> => {
          const world = await worldOn(id, wrap),
            topology = world.topology();

          let short = 0;

          world.entries().forEach((tile: Tile): void => {
            const label = `${tile.x()},${tile.y()}`,
              byDirection = (
                directions: readonly string[]
              ): ([number, number] | null)[] =>
                directions.map((direction: string) =>
                  topology.neighbour(tile.x(), tile.y(), direction)
                ),
              existing = (
                pairs: ([number, number] | null)[]
              ): ([number, number] | null)[] =>
                pairs.filter((pair) => pair !== null);

            expect(
              coordinates(
                tile
                  .getNeighbouringDirections()
                  .map((direction) => tile.neighbour(direction))
              ),
              label
            ).to.eql(byDirection(topology.directions()));
            expect(coordinates(tile.getNeighbours()), label).to.eql(
              existing(byDirection(topology.directions()))
            );
            expect(coordinates(tile.getAdjacent()), label).to.eql(
              existing(byDirection(topology.edgeDirections()))
            );
            expect(
              coordinates(tile.getSurroundingArea(2).entries()),
              label
            ).to.eql(topology.area(tile.x(), tile.y(), 2));

            tile.getNeighbouringDirections().forEach((direction): void => {
              if (tile.neighbour(direction) === null) {
                expect(
                  (): Tile => tile.getNeighbour(direction),
                  `${label} ${direction}`
                ).to.throw(RangeError, 'there is no tile there');

                return;
              }

              expect(tile.getNeighbour(direction)).to.equal(
                tile.neighbour(direction)
              );
            });

            tile.getNeighbours().forEach((neighbour: Tile): void => {
              expect(neighbour.isNeighbourOf(tile), label).true;
            });

            if (tile.getNeighbours().length < topology.directions().length) {
              short++;
            }
          });

          expect(short).to.be.above(0);
          expect(world.get(3, 5).getNeighbours()).length(
            topology.directions().length
          );
        });

        it(`should measure between tiles without crossing an edge (${name})`, async (): Promise<void> => {
          const world = await worldOn(id, wrap),
            wrapping = await worldOn(id),
            across = (
              on: World,
              [x, y]: [number, number],
              [toX, toY]: [number, number]
            ): number => on.get(x, y).distanceFrom(on.get(toX, toY));

          // Neighbours round a wrap east to west, and the width of the world
          //  apart without one.
          expect(wrapping.get(0, 0).isNeighbourOf(wrapping.get(width - 1, 0)))
            .true;
          expect(
            world.get(0, 0).isNeighbourOf(world.get(width - 1, 0))
          ).to.equal(wrap.x);
          expect(across(world, [0, 0], [width - 1, 0])).to.equal(
            world.topology().distance(0, 0, width - 1, 0)
          );
          expect(across(world, [0, 0], [width - 1, 0])).to.be[
            wrap.x ? 'most' : 'above'
          ](across(wrapping, [0, 0], [width - 1, 0]));
          expect(across(world, [0, 0], [0, height - 2])).to.be[
            wrap.y ? 'most' : 'above'
          ](across(wrapping, [0, 0], [0, height - 2]));
        });
      });

      it('should load a world saved before edges were recorded as wrapping both ways, and save that from then on', async (): Promise<void> => {
        const world = await worldOn(id),
          older = load(world, ['_wrapX', '_wrapY']);

        expect(older.wrapsX()).true;
        expect(older.wrapsY()).true;
        expect(older.topology().wrapsX()).true;
        expect(older.topology().wrapsY()).true;
        expect(older.stateKeys()).to.include('_wrapX');
        expect(older.stateKeys()).to.include('_wrapY');
        expect(coordinates(older.get(0, 0).getNeighbours())).to.eql(
          coordinates(world.get(0, 0).getNeighbours())
        );
        expect(older.get(-1, -1)).to.equal(world.get(width - 1, height - 1));
      });

      it('should find every tile of a wrapping world as its generator does', async (): Promise<void> => {
        const generator = new FillGenerator(height, width, Land, {
            topology: createTopology(id, width, height),
          }),
          world = await new World(
            generator,
            new RuleRegistry(),
            new LandMassRegistry()
          ).build(),
          tiles = world.entries();

        for (let x = -3 * width; x < 3 * width; x++) {
          for (let y = -3 * height; y < 3 * height; y++) {
            expect(world.get(x, y), `${x},${y}`).to.equal(
              tiles[generator.coordsToIndex(x, y)]
            );
            expect(world.tileAt(x, y), `${x},${y}`).to.equal(world.get(x, y));
          }
        }

        world.entries().forEach((tile: Tile): void => {
          expect(tile.getNeighbours()).length(
            world.topology().directions().length
          );
          expect(
            tile
              .getNeighbouringDirections()
              .map((direction) => tile.neighbour(direction))
          ).to.eql(tile.getNeighbours());
        });
      });
    });
  });

  it('should not join land across an edge into one land mass, nor call a tile coast for water across one', async (): Promise<void> => {
    // Land down the left and right columns, water between: one land mass
    //  round a wrap east to west, and two without.
    const columns = (
        wrap: TopologyWrap
      ): Promise<[World, LandMassRegistry]> => {
        const landMassRegistry = new LandMassRegistry(),
          land = new Land(),
          water = new Water(),
          row: Terrain[] = [land, water, water, water, water, land];

        return new World(
          new WrappingFixedWorldGenerator([row, row, row, row], {
            topology: createTopology('square', 6, 4, wrap),
          }),
          new RuleRegistry(),
          landMassRegistry
        )
          .build()
          .then((world): [World, LandMassRegistry] => [
            world,
            landMassRegistry,
          ]);
      },
      [wrapping, wrappingLandMasses] = await columns({}),
      [edged, edgedLandMasses] = await columns({ x: false }),
      // Water in the right column only: the left column is coast round a
      //  wrap, and inland without.
      shore = async (wrap: TopologyWrap): Promise<World> => {
        const land = new Land(),
          water = new Water(),
          row: Terrain[] = [land, land, land, land, land, water];

        return new World(
          new WrappingFixedWorldGenerator([row, row, row, row], {
            topology: createTopology('square', 6, 4, wrap),
          }),
          new RuleRegistry(),
          new LandMassRegistry()
        ).build();
      };

    expect(wrapping.wrapsX()).true;
    expect(wrappingLandMasses.entries()).length(1);
    expect(edged.wrapsX()).false;
    expect(edgedLandMasses.entries()).length(2);

    expect((await shore({})).get(0, 1).isCoast()).true;
    expect((await shore({ x: false })).get(0, 1).isCoast()).false;
    expect((await shore({ x: false })).get(4, 1).isCoast()).true;
  });

  topologyIds.forEach((id: TopologyId): void => {
    it(`should wrap both ways while a save from before edges is still loading, before \`onHydrated\` (${id})`, async (): Promise<void> => {
      const world = await worldOn(id),
        fields = world as unknown as { [key: string]: unknown },
        corner = world.get(0, 0),
        neighbours = coordinates(corner.getNeighbours()),
        last = world.get(width - 1, height - 1);

      // As the fields are once a load has filled them and before the world's
      //  own `onHydrated` has run: neither was in the save, and the caches
      //  are empty.
      delete fields._wrapX;
      delete fields._wrapY;
      fields._topology = null;
      (corner as unknown as { _neighbours: Tile[] })._neighbours = [];

      expect(world.wrapsX()).true;
      expect(world.wrapsY()).true;
      expect(world.topology().wrapsX()).true;
      expect(world.topology().wrapsY()).true;
      expect(world.get(-1, -1)).to.equal(last);
      expect(world.get(width, height)).to.equal(corner);
      expect(world.tileAt(-1, -1)).to.equal(last);
      expect(coordinates(corner.getNeighbours())).to.eql(neighbours);
      expect(corner.getNeighbours()).length(
        world.topology().directions().length
      );
    });
  });

  it('should fall back to `get` for a world from a copy without `tileAt`', async (): Promise<void> => {
    const world = await worldOn('square'),
      tile = world.get(0, 0);

    (world as unknown as { tileAt: unknown }).tileAt = undefined;

    expect(tile.neighbour('nw')).to.equal(world.get(width - 1, height - 1));
    expect(tile.getNeighbours()).length(8);
  });

  it('should have no tile at a position that is not a number, in a world with edges', async (): Promise<void> => {
    const world = await worldOn('square', { x: false, y: false });

    expect(world.tileAt(NaN, 0)).null;
    expect(world.tileAt(0, NaN)).null;
    expect((): Tile => world.get(NaN, NaN)).to.throw(RangeError);
  });
});
