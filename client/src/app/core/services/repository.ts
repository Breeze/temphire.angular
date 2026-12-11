import { Entity, EntityManager, EntityQuery, FetchStrategy } from 'breeze-client';
import type { KeyValues, OrderByPath, WhereObject } from 'breeze-client';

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

/** The properties of `T` that can be part of a key: those holding a string, number, boolean or date. */
export type KeyProperty<T> = {
  [P in keyof T]-?: NonNullable<T[P]> extends string | number | boolean | Date ? P : never;
}[keyof T] &
  string;

/** `true` if `K` is a union of more than one property name. */
type IsUnion<K, All = K> = K extends unknown ? ([All] extends [K] ? false : true) : never;

/**
 * The key of a `T` whose key is made of the properties `K`, typed from `T` itself.
 *
 * ```ts
 * Key<StaffingResource, 'id'>                    // string - a one-property key is its bare value
 * Key<OrderDetail, 'orderId' | 'productId'>      // { orderId: number; productId: number }
 * ```
 *
 * A composite key must name every one of its properties, and nothing else.  Like `Criteria<T>`,
 * this is the repository's own type, built from the entity class alone: callers never see Breeze's
 * key types.  Which properties form the key is stated by the repository (see `Repository`); Breeze
 * still checks that against the metadata when it makes the key.
 */
export type Key<T, K extends KeyProperty<T>> = [K] extends [never]
  ? never
  : true extends IsUnion<K>
    ? { [P in K]: T[P] }
    : T[K];

/** The key property a repository assumes unless it says otherwise: `id`, if `T` has one. */
export type DefaultKeyProperty<T> = Extract<'id', KeyProperty<T>>;

/** How `withId` finds an entity. */
export interface WithIdOptions {
  /**
   * Return the entity from the cache when the cache holds it, and query the server only when it
   * doesn't (the default).  `false` always queries the server, to load the entity afresh.
   */
  cacheFirst?: boolean;
}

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
 * doesn't hand Breeze types to its callers.  Likewise `withId` takes a `Key<T, K>`, the key's value
 * typed from `T`.  `K` names the key property, or the properties of a composite key, and defaults to
 * `id`, the key of every TempHire entity.  A type without an `id` must name its key, or `withId`
 * takes nothing:
 *
 * ```ts
 * new Repository(manager, StaffingResource).withId('...');
 * new Repository<OrderDetail, 'orderId' | 'productId'>(manager, OrderDetail)
 *   .withId({ orderId: 10248, productId: 11 });
 * ```
 *
 * `withId` reads the cache first unless told `{ cacheFirst: false }`; a repository that overrides
 * it decides what it loads, but takes the same option with the same default.
 */
export interface IRepository<T extends Entity, K extends KeyProperty<T> = DefaultKeyProperty<T>> {
  withId(key: Key<T, K>, options?: WithIdOptions): Promise<T | null>;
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
export class Repository<
  T extends Entity,
  K extends KeyProperty<T> = DefaultKeyProperty<T>,
> implements IRepository<T, K> {
  protected readonly defaultFetchStrategy: FetchStrategy;

  constructor(
    protected readonly manager: EntityManager,
    protected readonly entityCtor: EntityCtor<T>,
    protected readonly isCached = false,
  ) {
    this.defaultFetchStrategy = isCached ? FetchStrategy.FromLocalCache : FetchStrategy.FromServer;
  }

  async withId(key: Key<T, K>, { cacheFirst = true }: WithIdOptions = {}): Promise<T | null> {
    try {
      // A one-property key is its bare value, a composite key an object of named values: both are
      // forms `fetchEntityByKey` takes.  The cast is needed only because `K` is still generic here.
      const keyValues = key as string | number | boolean | Date | KeyValues<T>;
      const data = await this.manager.fetchEntityByKey(this.entityCtor, keyValues, cacheFirst);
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
