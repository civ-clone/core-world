import { Land, Water } from '@civ-clone/core-terrain/Types';
import { generateGenerator, generateWorld } from './lib/buildWorld';
import Built from '../Rules/Built';
import Shaped from '../Rules/Shaped';
import Effect from '@civ-clone/core-rule/Effect';
import FillGenerator from './lib/FillGenerator';
import Generator from '@civ-clone/core-world-generator/Generator';
import HexOddRTopology from '../HexOddRTopology';
import RuleRegistry from '@civ-clone/core-rule/RuleRegistry';
import SquareTopology from '../SquareTopology';
import World from '../World';
import WrappingFixedWorldGenerator from './lib/WrappingFixedWorldGenerator';
import * as chai from 'chai';
import * as spies from 'chai-spies';
import LandMassRegistry from '../LandMassRegistry';
import StaggeredIsoTopology from '../StaggeredIsoTopology';

const { expect, use } = chai;

use(spies);

describe('World', (): void => {
  it('should extract dimensions from the `Generator`', async (): Promise<void> => {
    const world = new World(new Generator(11, 12));

    expect(world.height()).to.equal(11);
    expect(world.width()).to.equal(12);
  });

  it('should return the expected `Tile`s', async (): Promise<void> => {
    const world = await generateWorld();

    expect(world.get(9, 9).x()).to.equal(9);
    expect(world.get(9, 9).y()).to.equal(9);
    expect(world.get(5, 4).x()).to.equal(5);
    expect(world.get(5, 4).y()).to.equal(4);
  });

  it('should own one square topology, rebuilt after hydration', async (): Promise<void> => {
    const world = await generateWorld(generateGenerator(5, 7)),
      topology = world.topology();

    expect(topology).instanceof(SquareTopology);
    expect(world.topology()).equal(topology);
    expect(topology.distance(0, 0, 6, 0)).to.equal(1);
    expect(topology.distance(0, 0, 0, 4)).to.equal(1);
    expect(World.transient).to.include('_topology');

    world.onHydrated();

    expect(world.topology()).not.equal(topology);
    expect(world.topology()).instanceof(SquareTopology);
  });

  it('should record the square topology id of a default generator, as a saved field', async (): Promise<void> => {
    const world = await generateWorld(generateGenerator(5, 7));

    expect(new World(new Generator(11, 12)).topologyId()).to.equal('square');
    expect(world.topologyId()).to.equal('square');
    expect(world.topology().id()).to.equal('square');
    expect(world.stateKeys()).to.include('_topologyId');
    expect(World.transient).not.to.include('_topologyId');
  });

  it("should take the id of its generator's topology and build its own topology from it", async (): Promise<void> => {
    const generatorTopology = new HexOddRTopology(6, 4),
      world = await generateWorld(
        new FillGenerator(4, 6, Land, { topology: generatorTopology })
      ),
      topology = world.topology();

    expect(world.topologyId()).to.equal('hex-odd-r');
    expect(topology).instanceof(HexOddRTopology);
    expect(topology).not.equal(generatorTopology);
    expect(topology.wrapsY()).to.be.true;
    expect(world.get(2, 2).getNeighbours()).length(6);
    // Odd row 1, column 5: its north-east neighbour wraps round to column 0
    // of row 0.
    expect(world.get(5, 1).isNeighbourOf(world.get(0, 0))).to.be.true;

    world.onHydrated();

    expect(world.topologyId()).to.equal('hex-odd-r');
    expect(world.topology()).not.equal(topology);
    expect(world.topology()).instanceof(HexOddRTopology);
  });

  it('should refuse, when first asked for its topology, a staggered or hexagonal world of odd height that wraps north to south', async (): Promise<void> => {
    const world = new World(
        new FillGenerator(5, 6, Land, {
          // Built without asking to wrap, so it does not wrap north to south,
          // which an odd height cannot: the world takes that from it.
          topology: new StaggeredIsoTopology(6, 5),
        })
      ),
      loaded = new World(new FillGenerator(4, 6, Land));

    expect(world.topologyId()).to.equal('staggered-iso');
    expect(world.wrapsY()).false;
    expect((): unknown => world.topology()).not.to.throw();
    expect(world.topology().wrapsY()).false;

    // Only a save could ask for both: a world's own generator's topology
    // would already have refused to be built.
    Object.assign(loaded, {
      _height: 5,
      _topologyId: 'staggered-iso',
      _wrapY: true,
    });

    expect((): unknown => loaded.topology()).to.throw(
      Error,
      'StaggeredIsoTopology: cannot make a 6x5 world that wraps north to south: the height must be even'
    );
  });

  it('should treat a generator topology without an id as square only when its class is a `SquareTopology`', async (): Promise<void> => {
    // A topology from a copy of `core-world` from before `id()`: its class is
    // not this copy's, so only its name can be compared.
    const fromOldCopy = (name: string): object => {
        const Class = class {};

        Object.defineProperty(Class, 'name', { value: name });

        return new Class();
      },
      worldOn = (topology: object): World => {
        const generator = generateGenerator(4, 4);

        generator.topology = (): any => topology;

        return new World(generator);
      };

    expect(worldOn(fromOldCopy('SquareTopology')).topologyId()).to.equal(
      'square'
    );
    expect((): unknown => worldOn(fromOldCopy('HexOddRTopology'))).to.throw(
      Error,
      "World: the generator's topology (HexOddRTopology) has no id(): the copy of core-world that core-world-generator uses predates topology ids"
    );
    expect((): unknown => worldOn({})).to.throw(
      Error,
      "World: the generator's topology (Object) has no id()"
    );
  });

  it('should record which generator made it, and keep it in a save', (): void => {
    class Named extends Generator {
      id(): string | null {
        return 'named';
      }
    }

    const world = new World(new Named(5, 7));

    expect(world.generatorId()).to.equal('named');
    expect(new World(new Generator(5, 7)).generatorId()).null;
    expect(world.stateKeys()).to.include('_generatorId');
    expect(World.transient).not.to.include('_generatorId');
  });

  it('should record no generator for one from a copy of core-world-generator without ids', (): void => {
    const generator = new Generator(5, 7) as unknown as { id?: unknown };

    // An older copy's generator has no `id()` at all.
    generator.id = undefined;

    expect(new World(generator as unknown as Generator).generatorId()).null;
  });

  it('should load a world saved without a generator id as made by none', async (): Promise<void> => {
    const world = await generateWorld(generateGenerator(5, 7)),
      fields = world as unknown as { [key: string]: unknown };

    delete fields._generatorId;

    world.onHydrated();

    expect(world.generatorId()).null;
    expect(world.stateKeys()).to.include('_generatorId');
  });

  it('should draw its seed only when first asked, as a saved whole number below 32,768, and keep it', async (): Promise<void> => {
    const world = await generateWorld(generateGenerator(5, 7)),
      draws: number[] = [0.5, 0.25],
      random = chai.spy((): number => draws.shift()!);

    expect(random).not.to.have.been.called();
    expect(world.stateKeys()).to.include('_seed');
    expect(World.transient).not.to.include('_seed');
    expect((world as unknown as { _seed: unknown })._seed).null;
    expect(world.seed(random)).to.equal(0x4000);
    expect(world.seed(random)).to.equal(0x4000);
    expect(random).to.have.been.called.once;
    expect(world.seed((): number => 0.9999999)).to.equal(0x4000);
    expect(
      new World(new Generator(5, 7)).seed((): number => 0.9999999)
    ).to.equal(0x7fff);
  });

  it('should keep its seed through a save and load, and draw one for a world saved unseeded or before seeds were recorded', async (): Promise<void> => {
    // As core-save-game's `hydrate` loads a world: a new object of its class, without running the constructor, given
    //  only the fields `stateKeys` saves, then `onHydrated`. Plain values go through JSON, as a save carries them; the
    //  references between entities are kept as they are.
    const load = (world: World): World => {
      const fields = world as unknown as { [key: string]: unknown },
        loaded = Object.create(World.prototype) as World;

      world.stateKeys().forEach((key: string): void => {
        const value = fields[key];

        (loaded as unknown as { [key: string]: unknown })[key] =
          value === null || typeof value !== 'object'
            ? JSON.parse(JSON.stringify(value ?? null))
            : value;
      });

      loaded.onHydrated();

      return loaded;
    };

    const seeded = await generateWorld(generateGenerator(5, 7)),
      unseeded = await generateWorld(generateGenerator(5, 7)),
      older = await generateWorld(generateGenerator(5, 7)),
      random = chai.spy((): number => 0.25);

    seeded.seed((): number => 0.5);

    expect(load(seeded).seed(random)).to.equal(0x4000);
    expect(random).not.to.have.been.called();

    const loadedUnseeded = load(unseeded);

    expect(random).not.to.have.been.called();
    expect(loadedUnseeded.seed(random)).to.equal(0x2000);
    expect(random).to.have.been.called.once;

    // A save from before the seed was recorded has no field for it.
    delete (older as unknown as { [key: string]: unknown })._seed;

    expect(load(older).seed((): number => 0.75)).to.equal(0x6000);
  });

  it('should load a world saved without a topology id as square, and save it from then on', async (): Promise<void> => {
    const world = await generateWorld(generateGenerator(5, 7)),
      fields = world as unknown as { [key: string]: unknown };

    // `hydrate` restores only the saved fields, without running the
    // constructor, so a save from before the id was recorded leaves it unset.
    delete fields._topologyId;

    expect(world.stateKeys()).not.to.include('_topologyId');

    world.onHydrated();

    expect(world.topologyId()).to.equal('square');
    expect(world.topology()).instanceof(SquareTopology);
    expect(world.stateKeys()).to.include('_topologyId');
  });

  it('should throw, when first asked for its topology, for a saved id it does not know', async (): Promise<void> => {
    const world = await generateWorld(generateGenerator(5, 7));

    (world as unknown as { [key: string]: unknown })._topologyId = 'triangle';
    world.onHydrated();

    expect(world.topologyId()).to.equal('triangle');
    expect((): unknown => world.topology()).to.throw(
      Error,
      "createTopology: unknown topology 'triangle'"
    );
  });

  it('should process `Built` `Rule`s when built', async (): Promise<void> => {
    const ruleRegistry = new RuleRegistry(),
      world = new World(generateGenerator(), ruleRegistry),
      worldBuiltSpy = chai.spy();

    ruleRegistry.register(
      new Built(
        new Effect((world) => {
          expect(world).instanceof(World);

          worldBuiltSpy();
        })
      )
    );

    await world.build();

    expect(worldBuiltSpy).called.once;
  });

  it('should process `Shaped` `Rule`s, with the land masses registered, before `Built` `Rule`s', async (): Promise<void> => {
    const ruleRegistry = new RuleRegistry(),
      landMassRegistry = new LandMassRegistry(),
      world = new World(
        generateGenerator(10, 10, Land),
        ruleRegistry,
        landMassRegistry
      ),
      order: string[] = [];

    // `Built` is registered first, so the order below comes from `World.build()`, not from registration.
    ruleRegistry.register(
      new Built(
        new Effect((built: World): void => {
          expect(built).to.equal(world);

          order.push('built');
        })
      ),
      new Shaped(
        new Effect((shaped: World): void => {
          expect(shaped).to.equal(world);
          expect(landMassRegistry.entries()).to.have.lengthOf(1);

          order.push('shaped');
        })
      )
    );

    await world.build();

    expect(order).to.deep.equal(['shaped', 'built']);
  });

  it('should generate the expected number of `LandMass`es', async (): Promise<void> => {
    const landMassRegistry = new LandMassRegistry();

    const world = await generateWorld(
      new WrappingFixedWorldGenerator([
        [
          new Land(),
          new Water(),
          new Water(),
          new Land(),
          new Water(),
          new Water(),
        ],
        [
          new Water(),
          new Water(),
          new Water(),
          new Land(),
          new Water(),
          new Water(),
        ],
        [
          new Land(),
          new Water(),
          new Land(),
          new Water(),
          new Water(),
          new Water(),
        ],
        [
          new Water(),
          new Water(),
          new Water(),
          new Water(),
          new Water(),
          new Water(),
        ],
        [
          new Land(),
          new Water(),
          new Land(),
          new Land(),
          new Water(),
          new Land(),
        ],
        [
          new Land(),
          new Water(),
          new Water(),
          new Water(),
          new Water(),
          new Water(),
        ],
      ]),
      undefined,
      landMassRegistry
    );

    expect(landMassRegistry.length).eq(4);
    expect(landMassRegistry.getByTile(world.get(0, 0))).eq(
      landMassRegistry.getByTile(world.get(0, 5))
    );
    expect(landMassRegistry.getByTile(world.get(0, 0))).not.eq(
      landMassRegistry.getByTile(world.get(3, 0))
    );
    expect(landMassRegistry.getByTile(world.get(0, 1))).null;
  });
});
