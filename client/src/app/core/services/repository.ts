import { Entity, EntityManager, EntityQuery, FetchStrategy } from 'breeze-client';
import type { OrderByPath, WhereObject } from 'breeze-client';

/** An entity class: one of the generated classes in `core/model`. */
export type EntityCtor<T extends Entity> = new () => T;

/**
 * What a repository filters by: a plain object, checked against `T` by the compiler.
 *
 * ```ts
 * { lastName: { startsWith: 'S' } }
 * { or: [{ firstName: 'Ann' }, { lastName: 'Ann' }] }
 * { addresses: { any: { city: 'Boston' } } }
 * ```
 *
 * A bare value means equals, several keys are and-ed, and a misspelled property or an operator
 * that doesn't fit the property's type is a compile error.  The same object filters a server query
 * and a cache query.
 *
 * It is Breeze's object form (`WhereObject`), imported as a type only: callers write plain data
 * and never build a Breeze `Predicate`, so this alias is the one place that names Breeze.  Stick to
 * properties and operators here; the form also takes a prebuilt `Predicate` inside `and`/`or`/`not`
 * and function keys such as `'toLower(lastName)'`, and those are Breeze's syntax, not the
 * repository's.
 */
export type Criteria<T> = WhereObject<T>;

/**
 * A property to order by, checked against `T`, optionally followed by ` desc`:
 * `'name'`, `'displayName desc'`, `'address.city'`.
 */
export type OrderBy<T> = OrderByPath<T>;

/**
 * Port of Punch's `IRepository<T>` (`DomainServices/Repositories/...`).
 *
 * The DevForce version wrapped an `EntityQuery<T>` and a `QueryStrategy`; this wraps a Breeze
 * `EntityQuery<T>` and a `FetchStrategy`.  `isCached` is the analogue of
 * `GlobalCacheRepository`'s `DefaultQueryStrategy = QueryStrategy.CacheOnly`: lookup repositories
 * are answered from the manager's cache, which was seeded by `EntityManagerProvider`, so they never
 * hit the network.
 *
 * Punch filtered with LINQ expressions; here a filter is a `Criteria<T>` object, so the interface
 * doesn't hand Breeze types to its callers.
 */
export interface IRepository<T extends Entity> {
  withId(key: string): Promise<T | null>;
  where(criteria: Criteria<T>): Promise<T[]>;
  whereInCache(criteria: Criteria<T>): T[];
  all(orderBy?: OrderBy<T>): Promise<T[]>;
  allInCache(orderBy?: OrderBy<T>): T[];
}

/**
 * A repository is keyed on a generated entity class rather than on a type name and a resource
 * name.  Passing the class to `EntityQuery.from` and `fetchEntityByKey` is what makes them typed -
 * `EntityQuery<StaffingResource>`, `QueryResult<StaffingResource>` - and the resource to query
 * ("StaffingResources") comes from the entity type's `defaultResourceName` in the metadata, which
 * matches the action names on the workspace's controller (`ResourceMgtController`).
 */
export class Repository<T extends Entity> implements IRepository<T> {
  protected readonly defaultFetchStrategy: FetchStrategy;

  constructor(
    protected readonly manager: EntityManager,
    protected readonly entityCtor: EntityCtor<T>,
    protected readonly isCached = false,
  ) {
    this.defaultFetchStrategy = isCached ? FetchStrategy.FromLocalCache : FetchStrategy.FromServer;
  }

  async withId(key: string): Promise<T | null> {
    try {
      const data = await this.manager.fetchEntityByKey(this.entityCtor, key, true);
      return data.entity;
    } catch (error) {
      if ((error as { status?: number }).status === 404) {
        return null;
      }
      throw error;
    }
  }

  where(criteria: Criteria<T>): Promise<T[]> {
    return this.executeQuery(this.baseQuery().where(criteria));
  }

  whereInCache(criteria: Criteria<T>): T[] {
    return this.executeCacheQuery(this.baseQuery().where(criteria));
  }

  all(orderBy?: OrderBy<T>): Promise<T[]> {
    const query = orderBy ? this.baseQuery().orderBy(orderBy) : this.baseQuery();
    return this.executeQuery(query);
  }

  allInCache(orderBy?: OrderBy<T>): T[] {
    const query = orderBy ? this.baseQuery().orderBy(orderBy) : this.baseQuery();
    return this.executeCacheQuery(query);
  }

  protected baseQuery(): EntityQuery<T> {
    return EntityQuery.from(this.entityCtor);
  }

  protected async executeQuery(query: EntityQuery<T>, fetchStrategy?: FetchStrategy): Promise<T[]> {
    const q = query.using(fetchStrategy ?? this.defaultFetchStrategy);

    try {
      const data = await this.manager.executeQuery(q);
      return data.results;
    } catch (error) {
      if ((error as { status?: number }).status === 404) {
        return [];
      }
      throw error;
    }
  }

  protected executeCacheQuery(query: EntityQuery<T>): T[] {
    return this.manager.executeQueryLocally(query);
  }
}
