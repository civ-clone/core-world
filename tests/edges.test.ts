import { ITopology, TopologyId, TopologyWrap } from '../Topology';
import HexOddRTopology from '../HexOddRTopology';
import SquareTopology from '../SquareTopology';
import StaggeredIsoTopology from '../StaggeredIsoTopology';
import { createTopology, topologyIds } from '../topologies';
import { expect } from 'chai';

type Pair = [number, number];

const key = (x: number, y: number): string => `${x},${y}`;

// Every tile of a `width × height` world.
const tiles = (width: number, height: number): Pair[] => {
  const all: Pair[] = [];

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      all.push([x, y]);
    }
  }

  return all;
};

// Steps from (x, y) to every tile it can reach, by breadth-first search over
//  `neighbour`: what `steps` must agree with, whatever the edges.
const stepsFrom = (
  topology: ITopology,
  x: number,
  y: number
): Map<string, number> => {
  const steps = new Map<string, number>([[key(x, y), 0]]),
    queue: Pair[] = [[x, y]];

  while (queue.length) {
    const [currentX, currentY] = queue.shift() as Pair,
      current = steps.get(key(currentX, currentY)) as number;

    topology.directions().forEach((direction: string): void => {
      const neighbour = topology.neighbour(currentX, currentY, direction);

      if (neighbour === null || steps.has(key(...neighbour))) {
        return;
      }

      steps.set(key(...neighbour), current + 1);
      queue.push(neighbour);
    });
  }

  return steps;
};

// The three ways a world can have edges. Both axes wrapping is what every
//  other test file covers.
const edged: { name: string; wrap: Required<TopologyWrap> }[] = [
    { name: 'edges east and west', wrap: { x: false, y: true } },
    { name: 'edges north and south', wrap: { x: true, y: false } },
    { name: 'edges on every side', wrap: { x: false, y: false } },
  ],
  // Wide and tall enough that an area of radius 2 never meets itself round a
  //  wrap (on the staggered grid it is nine rows tall), and of even height,
  //  so that the staggered and hexagonal grids can wrap north to south.
  width = 7,
  height = 12;

describe('a world with edges', (): void => {
  topologyIds.forEach((id: TopologyId): void => {
    describe(id, (): void => {
      edged.forEach(({ name, wrap }): void => {
        describe(name, (): void => {
          const topology = createTopology(id, width, height, wrap),
            wrapping = createTopology(id, width, height);

          it('should say which axes wrap', (): void => {
            expect(topology.id()).to.equal(id);
            expect(topology.wrapsX()).to.equal(wrap.x);
            expect(topology.wrapsY()).to.equal(wrap.y);
          });

          it('should have no neighbour off an edge, and the wrapping grid\u2019s neighbour everywhere else', (): void => {
            let missing = 0;

            tiles(width, height).forEach(([x, y]: Pair): void => {
              topology.directions().forEach((direction: string): void => {
                const [dx, dy] = topology.offset(direction, x, y),
                  offX = x + dx < 0 || x + dx >= width,
                  offY = y + dy < 0 || y + dy >= height,
                  neighbour = topology.neighbour(x, y, direction);

                if ((offX && !wrap.x) || (offY && !wrap.y)) {
                  missing++;

                  expect(neighbour, `${key(x, y)} ${direction}`).null;

                  return;
                }

                expect(neighbour, `${key(x, y)} ${direction}`).to.eql(
                  wrapping.neighbour(x, y, direction)
                );
              });
            });

            expect(missing).to.be.above(0);
          });

          it('should be a neighbour of each of its neighbours', (): void => {
            tiles(width, height).forEach(([x, y]: Pair): void => {
              topology.directions().forEach((direction: string): void => {
                const neighbour = topology.neighbour(x, y, direction);

                if (neighbour === null) {
                  return;
                }

                expect(
                  topology
                    .directions()
                    .map((back: string) =>
                      topology.neighbour(...neighbour, back)
                    )
                    .filter((tile): tile is Pair => tile !== null)
                    .map((tile) => key(...tile)),
                  `${key(x, y)} ${direction}`
                ).to.include(key(x, y));
              });
            });
          });

          it('should count the steps a breadth-first search over its neighbours takes, for every pair', (): void => {
            tiles(width, height).forEach(([x, y]: Pair): void => {
              const searched = stepsFrom(topology, x, y);

              expect(searched.size).to.equal(width * height);

              tiles(width, height).forEach(([toX, toY]: Pair): void => {
                expect(
                  topology.steps(x, y, toX, toY),
                  `${key(x, y)} to ${key(toX, toY)}`
                ).to.equal(searched.get(key(toX, toY)));
              });
            });
          });

          it('should not measure the short way round across an edge', (): void => {
            // Opposite ends of the same row and of the same column: one step
            //  apart, or two, round a wrap, and the whole world apart without.
            const acrossX = topology.steps(0, 0, width - 1, 0),
              acrossY = topology.steps(0, 0, 0, height - 2);

            expect(wrapping.steps(0, 0, width - 1, 0)).to.equal(1);
            expect(acrossX).to.equal(wrap.x ? 1 : width - 1);
            expect(acrossY).to.equal(
              wrap.y
                ? wrapping.steps(0, 0, 0, height - 2)
                : createTopology(id, width, height, {
                    x: false,
                    y: false,
                  }).steps(0, 0, 0, height - 2)
            );
            expect(acrossY).to.be.above(
              wrap.y ? 0 : wrapping.steps(0, 0, 0, height - 2)
            );

            expect(topology.distance(0, 0, width - 1, 0)).to.be[
              wrap.x ? 'most' : 'above'
            ](wrapping.distance(0, 0, width - 1, 0));
            expect(topology.distance(0, 0, 0, height - 2)).to.be[
              wrap.y ? 'most' : 'above'
            ](wrapping.distance(0, 0, 0, height - 2));
          });

          it('should measure distance as the wrapping grid does wherever the direct way is the short way, and never shorter', (): void => {
            tiles(width, height).forEach(([x, y]: Pair): void => {
              tiles(width, height).forEach(([toX, toY]: Pair): void => {
                const distance = topology.distance(x, y, toX, toY),
                  label = `${key(x, y)} to ${key(toX, toY)}`;

                expect(distance, label).to.be.least(
                  wrapping.distance(x, y, toX, toY)
                );
                expect(distance, label).to.equal(
                  topology.distance(toX, toY, x, y)
                );

                // The staggered grid measures east to west in half tiles,
                //  from the tiles' centres, so compare those.
                const acrossX =
                    id === 'square'
                      ? Math.abs(x - toX) * 2
                      : Math.abs(2 * (x - toX) + (y & 1) - (toY & 1)),
                  direct =
                    (wrap.x || acrossX < width) &&
                    (wrap.y || Math.abs(y - toY) * 2 < height);

                if (direct) {
                  expect(distance, label).to.equal(
                    wrapping.distance(x, y, toX, toY)
                  );
                }
              });
            });
          });

          it('should give a logical delta that walks from one tile to the other without leaving the world', (): void => {
            if (topology.logicalDelta(0, 0, 0, 0) === null) {
              // The hexagonal grid has no square axes, with or without edges.
              expect(id).to.equal('hex-odd-r');

              return;
            }

            // Which way each logical axis steps: on the square grid they are
            //  east and south, on the staggered one south-east and south-west.
            const [alongA, alongB] =
                id === 'square' ? ['e', 's'] : ['se', 'sw'],
              [backA, backB] = id === 'square' ? ['w', 'n'] : ['nw', 'ne'],
              all = createTopology(id, width * 3, height * 3 + (height % 2));

            tiles(width, height).forEach(([x, y]: Pair): void => {
              tiles(width, height).forEach(([toX, toY]: Pair): void => {
                const delta = topology.logicalDelta(x, y, toX, toY) as Pair,
                  label = `${key(x, y)} to ${key(toX, toY)}`;

                expect(Object.is(delta[0], -0), label).false;
                expect(Object.is(delta[1], -0), label).false;
                expect(Math.max(...delta.map(Math.abs)), label).to.equal(
                  topology.steps(x, y, toX, toY)
                );
                expect(Math.hypot(...delta), label).to.equal(
                  topology.distance(x, y, toX, toY)
                );

                if (wrap.x || wrap.y) {
                  return;
                }

                // With edges on every side the walk is the direct one, so it
                //  ends on the same tile of a larger world that it is laid
                //  in the middle of.
                let at: Pair = [x + width, y + height];

                for (let step = 0; step < Math.abs(delta[0]); step++) {
                  at = all.neighbour(
                    ...at,
                    delta[0] > 0 ? alongA : backA
                  ) as Pair;
                }

                for (let step = 0; step < Math.abs(delta[1]); step++) {
                  at = all.neighbour(
                    ...at,
                    delta[1] > 0 ? alongB : backB
                  ) as Pair;
                }

                expect(at, label).to.eql([toX + width, toY + height]);
              });
            });
          });

          it('should leave out of an area the tiles off an edge, and keep the rest in the wrapping grid\u2019s order', (): void => {
            let clipped = 0;

            tiles(width, height).forEach(([x, y]: Pair): void => {
              [0, 1, 2].forEach((radius: number): void => {
                const area = topology.area(x, y, radius),
                  // In a world this size the wrapping area never repeats a
                  //  tile, and a tile of it is off an edge exactly when it is
                  //  further than the radius without the wrap.
                  expected = wrapping
                    .area(x, y, radius)
                    .filter(
                      ([areaX, areaY]: Pair): boolean =>
                        topology.steps(x, y, areaX, areaY) <= radius
                    );

                expect(area, `${key(x, y)} radius ${radius}`).to.eql(expected);
                expect(new Set(area.map((tile) => key(...tile))).size).to.equal(
                  area.length
                );

                area.forEach(([areaX, areaY]: Pair): void => {
                  expect(areaX).to.be.within(0, width - 1);
                  expect(areaY).to.be.within(0, height - 1);
                });

                if (area.length < wrapping.area(x, y, radius).length) {
                  clipped++;
                }
              });
            });

            expect(clipped).to.be.above(0);
          });

          it('should give a tile away from the edges the area it has when the world wraps', (): void => {
            expect(topology.area(3, 5, 2)).to.eql(wrapping.area(3, 5, 2));
            expect(topology.area(3, 6, 2)).to.eql(wrapping.area(3, 6, 2));
          });
        });
      });

      it('should have the fewest neighbours in a corner of a world with edges on every side', (): void => {
        const topology = createTopology(id, width, height, {
            x: false,
            y: false,
          }),
          count = (x: number, y: number): number =>
            topology
              .directions()
              .filter(
                (direction: string): boolean =>
                  topology.neighbour(x, y, direction) !== null
              ).length,
          corners = [
            count(0, 0),
            count(width - 1, 0),
            count(0, height - 1),
            count(width - 1, height - 1),
          ];

        // A square corner keeps 3 of its 8. The staggered and the hexagonal
        //  rows put two corners half a tile further out than the other two,
        //  which have a neighbour more: 3 or 4 of 8, and 2 or 3 of 6.
        expect(corners).to.eql(
          {
            square: [3, 3, 3, 3],
            'staggered-iso': [3, 4, 4, 3],
            'hex-odd-r': [2, 3, 3, 2],
          }[id]
        );
        expect(count(3, 5)).to.equal(topology.directions().length);
      });

      it('should wrap both ways unless told otherwise, and each axis by itself', (): void => {
        const wraps = (topology: ITopology): [boolean, boolean] => [
          topology.wrapsX(),
          topology.wrapsY(),
        ];

        expect(wraps(createTopology(id, width, height))).to.eql([true, true]);
        expect(wraps(createTopology(id, width, height, {}))).to.eql([
          true,
          true,
        ]);
        expect(wraps(createTopology(id, width, height, { x: false }))).to.eql([
          false,
          true,
        ]);
        expect(wraps(createTopology(id, width, height, { y: false }))).to.eql([
          true,
          false,
        ]);
        expect(
          wraps(createTopology(id, width, height, { x: true, y: true }))
        ).to.eql([true, true]);
      });

      it('should need an even height only to wrap north to south', (): void => {
        const build = (wrap?: TopologyWrap) => (): ITopology =>
          createTopology(id, 6, 5, wrap);

        expect(build({ y: false })).not.to.throw();
        expect(build({ x: false, y: false })).not.to.throw();
        expect(build({ y: false })().wrapsY()).false;

        if (id === 'square') {
          expect(build()).not.to.throw();
          expect(build({ x: false })).not.to.throw();

          return;
        }

        expect(build()).to.throw(Error, 'the height must be even');
        expect(build({ x: false })).to.throw(Error, 'the height must be even');
      });

      it('should refuse a size that is not whole or is less than one, with or without edges', (): void => {
        [{}, { x: false }, { y: false }, { x: false, y: false }].forEach(
          (wrap: TopologyWrap): void => {
            expect((): ITopology => createTopology(id, 0, 4, wrap)).to.throw(
              Error,
              'cannot make a 0x4 world'
            );
            expect((): ITopology => createTopology(id, 4, 1.5, wrap)).to.throw(
              Error,
              'cannot make a 4x1.5 world'
            );
          }
        );
      });
    });
  });

  it('should count the steps of a breadth-first search on small, narrow and odd worlds too, whatever wraps', (): void => {
    // `[width, height]`: a single tile, a single column and a single row, two
    //  wide, and odd and even heights, for the parity of the staggered rows.
    const sizes: Pair[] = [
      [1, 1],
      [1, 4],
      [4, 1],
      [2, 2],
      [2, 5],
      [3, 5],
      [4, 3],
      [5, 4],
      [6, 6],
    ];

    topologyIds.forEach((id: TopologyId): void => {
      sizes.forEach(([sizeX, sizeY]: Pair): void => {
        [true, false].forEach((x: boolean): void => {
          [true, false].forEach((y: boolean): void => {
            // The staggered and hexagonal grids cannot wrap an odd height.
            if (y && id !== 'square' && sizeY % 2 !== 0) {
              return;
            }

            const topology = createTopology(id, sizeX, sizeY, { x, y }),
              label = `${id} ${sizeX}x${sizeY} x:${x} y:${y}`;

            tiles(sizeX, sizeY).forEach(([fromX, fromY]: Pair): void => {
              const searched = stepsFrom(topology, fromX, fromY);

              expect(searched.size, label).to.equal(sizeX * sizeY);

              tiles(sizeX, sizeY).forEach(([toX, toY]: Pair): void => {
                const steps = topology.steps(fromX, fromY, toX, toY),
                  pair = `${label} ${key(fromX, fromY)} to ${key(toX, toY)}`;

                expect(steps, pair).to.equal(searched.get(key(toX, toY)));
                expect(steps, pair).to.equal(
                  topology.steps(toX, toY, fromX, fromY)
                );

                // Every tile within a radius is in the area of that radius,
                //  and nothing further is.
                expect(
                  topology
                    .area(fromX, fromY, 2)
                    .some(
                      ([areaX, areaY]: Pair): boolean =>
                        areaX === toX && areaY === toY
                    ),
                  pair
                ).to.equal(steps <= 2);
              });
            });
          });
        });
      });
    });
  });

  it('should take whether each grid wraps north to south, then east to west, when built directly', (): void => {
    const wraps = (topology: ITopology): [boolean, boolean] => [
      topology.wrapsX(),
      topology.wrapsY(),
    ];

    expect(wraps(new SquareTopology(4, 4))).to.eql([true, true]);
    expect(wraps(new SquareTopology(4, 4, false))).to.eql([true, false]);
    expect(wraps(new SquareTopology(4, 4, true, false))).to.eql([false, true]);
    expect(wraps(new SquareTopology(4, 4, false, false))).to.eql([
      false,
      false,
    ]);

    [StaggeredIsoTopology, HexOddRTopology].forEach((Topology): void => {
      expect(wraps(new Topology(4, 4))).to.eql([true, true]);
      // An odd height cannot wrap north to south, and by default does not.
      expect(wraps(new Topology(4, 5))).to.eql([true, false]);
      expect(wraps(new Topology(4, 4, false))).to.eql([true, false]);
      expect(wraps(new Topology(4, 4, true, false))).to.eql([false, true]);
      expect(wraps(new Topology(4, 5, undefined, false))).to.eql([
        false,
        false,
      ]);
    });
  });

  it('should measure a square world with edges on every side as a flat map', (): void => {
    const topology = new SquareTopology(10, 6, false, false);

    expect(topology.distance(0, 0, 9, 0)).to.equal(9);
    expect(topology.distance(0, 0, 0, 5)).to.equal(5);
    expect(topology.distance(0, 0, 9, 5)).to.equal(Math.hypot(9, 5));
    expect(topology.steps(0, 0, 9, 5)).to.equal(9);
    expect(topology.logicalDelta(0, 0, 9, 5)).to.eql([9, 5]);
    expect(topology.logicalDelta(9, 5, 0, 0)).to.eql([-9, -5]);
    expect(topology.neighbour(0, 0, 'nw')).null;
    expect(topology.neighbour(0, 0, 'n')).null;
    expect(topology.neighbour(0, 0, 'w')).null;
    expect(topology.neighbour(0, 0, 'se')).to.eql([1, 1]);
    expect(topology.neighbour(9, 5, 'se')).null;
    // x-major, as ever, without the column and row that are off the map.
    expect(topology.area(0, 0, 1)).to.eql([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ]);
    expect(topology.area(9, 3, 1)).to.eql([
      [8, 2],
      [8, 3],
      [8, 4],
      [9, 2],
      [9, 3],
      [9, 4],
    ]);
  });
});
