import { EntityManager, EntityQuery } from 'breeze-client';

import { StaffingResource } from '../model';
import { Repository } from './repository';

/**
 * Port of `DomainServices/Repositories/StaffingResourceRepository.cs`.  The repository decides what
 * loading a resource brings with it, so every caller of `withId` gets a resource with all of its
 * children, and none has to know which ones the screens need.
 *
 * The original's `GetKeyQuery` included the addresses and phone numbers, and DevForce's
 * `RelatedEntityList<T>` faulted the other collections in lazily.  Breeze has no lazy loading, so
 * every child collection is requested up front with `expand`.
 */
export class StaffingResourceRepository extends Repository<StaffingResource> {
  constructor(manager: EntityManager) {
    super(manager, StaffingResource);
  }

  /**
   * The resource with its addresses, phone numbers, rates, skills and work experience, or `null`
   * if there is none.
   *
   * From the server, unless `cacheFirst` is set and the cache holds the resource.  A resource in the
   * cache isn't in general known to have its children loaded, so set it only for the shared unit of
   * work, as view mode does: everything in its cache was loaded here, and every save drops that
   * cache before `commit()` resolves (`UnitOfWorkManager`), so a resource it holds is complete and
   * never older than the last save.  DevForce's query cache did this by itself, answering a query it
   * had seen before from the cache; Breeze runs every query on the server, so it is asked for here.
   */
  override async withId(
    key: string,
    options?: { cacheFirst?: boolean },
  ): Promise<StaffingResource | null> {
    if (options?.cacheFirst) {
      const cached = this.manager.getEntityByKey(StaffingResource, key);
      if (cached) {
        return cached;
      }
    }

    const query = EntityQuery.from(StaffingResource)
      .where({ id: key })
      .expand(['addresses', 'phoneNumbers', 'rates', 'skills', 'workExperience'].join(','));

    const results = await this.executeQuery(query);

    return results[0] ?? null;
  }
}
