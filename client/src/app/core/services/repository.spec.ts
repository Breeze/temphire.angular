import {
  DataService,
  DataType,
  EntityBase,
  EntityManager,
  EntityState,
  EntityType,
  FetchStrategy,
  MetadataStore,
  QueryResult,
} from 'breeze-client';
import type { EntityQuery } from 'breeze-client';
import { vi } from 'vitest';

import metadata from '../../../../metadata.json';
import { State, registerModelClasses } from '../model';
import { Key, Repository } from './repository';

/** An entity with a composite key, which TempHire's model doesn't have. */
class OrderLine extends EntityBase {
  declare orderId: number;
  declare productId: string;
  declare quantity: number;
}

/**
 * A repository filters by a plain `Criteria<T>` object, so its callers never build a Breeze
 * `Predicate`.  The same object filters a server query and a cache query.
 */
describe('Repository', () => {
  const metadataStore = new MetadataStore();
  metadataStore.importMetadata(metadata);
  registerModelClasses(metadataStore);

  // `fetchEntityByKey` wants a service even when the cache answers.
  const dataService = new DataService({ serviceName: 'api/test', hasServerMetadata: false });

  /** A manager holding three states, whose server queries are recorded and answer nothing. */
  function setUp() {
    const manager = new EntityManager({ metadataStore, dataService });
    for (const [id, name] of [
      ['s1', 'Nevada'],
      ['s2', 'New York'],
      ['s3', 'Ohio'],
    ]) {
      manager.createEntity('State', { id, name, shortName: id }, EntityState.Unchanged);
    }
    const queries: EntityQuery[] = [];
    vi.spyOn(manager, 'executeQuery').mockImplementation(async (query) => {
      queries.push(query as unknown as EntityQuery);
      return { results: [] } as unknown as QueryResult;
    });
    return { states: new Repository(manager, State), queries };
  }

  const names = (states: State[]) => states.map((state) => state.name);

  it('filters the cache with a criteria object', () => {
    const { states } = setUp();

    expect(names(states.whereInCache({ name: { startsWith: 'N' } })).sort()).toEqual([
      'Nevada',
      'New York',
    ]);
    expect(
      names(states.whereInCache({ or: [{ name: 'Ohio' }, { shortName: 's1' }] })).sort(),
    ).toEqual(['Nevada', 'Ohio']);
  });

  it('sends the same criteria object to the server', async () => {
    const { states, queries } = setUp();

    await states.where({ name: { startsWith: 'N' } });

    const [query] = queries;
    expect(query.resourceName).toBe('States');
    expect(query.wherePredicate?.toJSON()).toEqual({ name: { startswith: 'N' } });
    expect(query.queryOptions?.fetchStrategy).toBe(FetchStrategy.FromServer);
  });

  it('fetches an entity by its key, typed from the entity class', async () => {
    const { states } = setUp();

    expect((await states.withId('s2'))?.name).toBe('New York');
  });

  it('reads the cache first unless told to go to the server', async () => {
    const { states, queries } = setUp();

    await states.withId('s2');
    expect(queries).toHaveLength(0);

    await states.withId('s2', { cacheFirst: false });
    const [query] = queries;
    expect(query.resourceName).toBe('States');
    expect(query.wherePredicate?.toJSON()).toEqual({ id: 's2' });
  });

  it('fetches an entity by a composite key, given by property name', async () => {
    const store = new MetadataStore();
    store.addEntityType(
      new EntityType({
        shortName: 'OrderLine',
        namespace: 'Test',
        dataProperties: {
          orderId: { dataType: DataType.Int32, isPartOfKey: true },
          productId: { dataType: DataType.String, isPartOfKey: true },
          quantity: { dataType: DataType.Int32 },
        },
      }),
    );
    store.registerEntityTypeCtor('OrderLine', OrderLine);
    const manager = new EntityManager({ metadataStore: store, dataService });
    for (const [orderId, productId, quantity] of [
      [1, 'p1', 5],
      [1, 'p2', 7],
      [2, 'p1', 9],
    ] as const) {
      manager.createEntity('OrderLine', { orderId, productId, quantity }, EntityState.Unchanged);
    }
    const lines = new Repository<OrderLine, 'orderId' | 'productId'>(manager, OrderLine);

    expect((await lines.withId({ orderId: 1, productId: 'p2' }))?.quantity).toBe(7);
    expect((await lines.withId({ productId: 'p1', orderId: 2 }))?.quantity).toBe(9);
  });

  it('orders the cache by a checked property path', () => {
    const { states } = setUp();

    expect(names(states.allInCache('name desc'))).toEqual(['Ohio', 'New York', 'Nevada']);
  });
});

// Compile-time only, never invoked: what the compiler must reject.
function compilerMustReject(states: Repository<State>) {
  // @ts-expect-error - no such property
  states.whereInCache({ nme: 'Ohio' });
  // @ts-expect-error - a string property compared with a number
  states.whereInCache({ name: { gt: 1 } });
  // @ts-expect-error - no such property to order by
  states.allInCache('nme');
  // @ts-expect-error - a one-property key is its bare value, of the key property's type
  states.withId(1);
  // @ts-expect-error - ... not an object
  states.withId({ id: 's1' });
}

// A composite key names every key property, with its type, and nothing else.
type LineKey = Key<OrderLine, 'orderId' | 'productId'>;
const lineKey: LineKey = { orderId: 1, productId: 'p1' };
// @ts-expect-error - a key property is missing
const partialKey: LineKey = { orderId: 1 };
// @ts-expect-error - a key property of the wrong type
const wrongTypeKey: LineKey = { orderId: '1', productId: 'p1' };
// @ts-expect-error - not a key property
const extraKey: LineKey = { orderId: 1, productId: 'p1', quantity: 2 };
// @ts-expect-error - a type without an `id` has no key until its repository names one
const noKey: Key<OrderLine, Extract<'id', keyof OrderLine>> = 1;

export const _compileTimeOnly = [
  compilerMustReject,
  lineKey,
  partialKey,
  wrongTypeKey,
  extraKey,
  noKey,
];
