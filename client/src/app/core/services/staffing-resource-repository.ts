import { EntityManager, EntityQuery } from 'breeze-client';
import type { InitialValues } from 'breeze-client';

import { StaffingResource } from '../model';
import { Key, Repository, WithIdOptions } from './repository';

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
   * From the cache when it holds the resource, as for every repository, unless `cacheFirst` is
   * `false`.  A resource in the cache isn't in general known to have its children loaded, so the
   * caller decides: view mode reads the shared unit of work's cache, where everything was loaded
   * here, and every save drops that cache before `commit()` resolves (`UnitOfWorkManager`), so a
   * resource it holds is complete and never older than the last save.  A sandbox passes `false`,
   * to edit what the server holds now.  DevForce's query cache did this by itself, answering a
   * query it had seen before from the cache; Breeze runs every query on the server, so it is asked
   * for here.
   */
  override async withId(
    key: Key<StaffingResource, 'id'>,
    { cacheFirst = true }: WithIdOptions = {},
  ): Promise<StaffingResource | null> {
    if (cacheFirst) {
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

  /**
   * A new resource, unsaved, with its id generated.  `values` is checked against the class.
   *
   * Port of `DomainServices/Factories/StaffingResourceFactory.cs`.  The original also gave a new
   * resource a default (primary) address and phone number, so that the "must have at least one of
   * each" rule was satisfied the moment the entity existed, and creating several entities was a
   * factory's work.  Here the resource is created alone: the rule is in the validation metadata, so
   * the resource breaks it, and nothing is saved, until the user adds an address and a phone number.
   */
  create(values: InitialValues<StaffingResource>): StaffingResource {
    return this.manager.createEntity(StaffingResource, values);
  }
}
