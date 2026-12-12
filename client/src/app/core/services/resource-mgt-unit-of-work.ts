import { environment } from '../../../environments/environment';
import {
  Address,
  AddressType,
  PhoneNumber,
  PhoneNumberType,
  Rate,
  RateType,
  Skill,
  State,
  WorkExperienceItem,
} from '../model';
import { EntityManagerProvider } from './entity-manager-provider';
import { Repository } from './repository';
import { StaffingResourceRepository } from './staffing-resource-repository';
import { StaffingResourceSearchService } from './staffing-resource-search-service';
import { UnitOfWork } from './unit-of-work';

/**
 * Port of `DomainServices/IResourceMgtUnitOfWork.cs` + `ResourceMgtUnitOfWork.cs`.
 *
 * The lookup repositories pass `isCached = true`, which is the Breeze equivalent of DevForce's
 * `QueryStrategy.CacheOnly` on a `GlobalCacheRepository`: they read the lookups loaded at sign-in
 * and never query the server.
 */
export class ResourceMgtUnitOfWork extends UnitOfWork {
  /**
   * Its `withId` loads a resource with all of its children: what the detail screens expect of any
   * resource they show.  View mode reads the shared unit of work's cache first; a sandbox passes
   * `cacheFirst: false` to load the resource from the server.  Its `create` starts a new one.
   */
  readonly staffingResources: StaffingResourceRepository;
  readonly addresses: Repository<Address>;
  readonly phoneNumbers: Repository<PhoneNumber>;
  readonly rates: Repository<Rate>;
  readonly skills: Repository<Skill>;
  readonly workExperienceItems: Repository<WorkExperienceItem>;

  readonly addressTypes: Repository<AddressType>;
  readonly phoneNumberTypes: Repository<PhoneNumberType>;
  readonly rateTypes: Repository<RateType>;
  readonly states: Repository<State>;

  /** Port of `IResourceMgtUnitOfWork.Search`: the search pane's query. */
  readonly search: StaffingResourceSearchService;

  constructor(emProvider: EntityManagerProvider, onCommitted?: () => void) {
    // Every query and save of this unit of work goes to `ResourceMgtController`.
    super(emProvider, environment.resourceMgtApiRoot, onCommitted);

    this.staffingResources = new StaffingResourceRepository(this.manager);
    this.addresses = this.createRepository(Address);
    this.phoneNumbers = this.createRepository(PhoneNumber);
    this.rates = this.createRepository(Rate);
    this.skills = this.createRepository(Skill);
    this.workExperienceItems = this.createRepository(WorkExperienceItem);

    this.addressTypes = this.createRepository(AddressType, true);
    this.phoneNumberTypes = this.createRepository(PhoneNumberType, true);
    this.rateTypes = this.createRepository(RateType, true);
    this.states = this.createRepository(State, true);

    this.search = new StaffingResourceSearchService(this.manager);
  }
}
