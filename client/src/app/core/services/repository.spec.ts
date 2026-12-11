import { EntityManager, EntityState, FetchStrategy, MetadataStore, QueryResult } from 'breeze-client';
import type { EntityQuery } from 'breeze-client';
import { vi } from 'vitest';

import metadata from '../../../../metadata.json';
import { State, registerModelClasses } from '../model';
import { Repository } from './repository';

/**
 * A repository filters by a plain `Criteria<T>` object, so its callers never build a Breeze
 * `Predicate`.  The same object filters a server query and a cache query.
 */
describe('Repository', () => {
  const metadataStore = new MetadataStore();
  metadataStore.importMetadata(metadata);
  registerModelClasses(metadataStore);

  /** A manager holding three states, whose server queries are recorded and answer nothing. */
  function setUp() {
    const manager = new EntityManager({ metadataStore });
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
    expect(names(states.whereInCache({ or: [{ name: 'Ohio' }, { shortName: 's1' }] })).sort()).toEqual([
      'Nevada',
      'Ohio',
    ]);
  });

  it('sends the same criteria object to the server', async () => {
    const { states, queries } = setUp();

    await states.where({ name: { startsWith: 'N' } });

    const [query] = queries;
    expect(query.resourceName).toBe('States');
    expect(query.wherePredicate?.toJSON()).toEqual({ name: { startswith: 'N' } });
    expect(query.queryOptions?.fetchStrategy).toBe(FetchStrategy.FromServer);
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
}

export const _compileTimeOnly = compilerMustReject;
