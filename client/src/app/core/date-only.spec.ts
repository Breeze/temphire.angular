import { DataService, EntityManager, EntityQuery, MetadataStore, config } from 'breeze-client';
import { vi } from 'vitest';

import metadata from '../../../metadata.json';
import { StaffingResource, WorkExperienceItem, registerModelClasses } from './model';

/**
 * Date of birth, hire date and a job's From and To are calendar dates: `DateOnly` in the server's
 * metadata, `"2005-08-04"` on the wire.  As `DateTime`s they arrived as
 * `"2005-08-04T00:00:00.0000000"`, without a time zone, and Breeze reads a value with fractional
 * seconds and no time zone as UTC: UTC midnight, the evening before west of Greenwich.  These run the query and the save through Breeze's own data service adapter, in time
 * zones on both sides of Greenwich, with only `fetch` replaced.
 */
describe('date-only properties', () => {
  const metadataStore = new MetadataStore();
  metadataStore.importMetadata(metadata);
  registerModelClasses(metadataStore);

  const resourceId = '11111111-1111-1111-1111-111111111111';
  const jobId = '22222222-2222-2222-2222-222222222222';

  /** What `api/resourcemgt/StaffingResources?$expand=WorkExperience` answers for Janet Leverling. */
  const queryResult = [
    {
      $id: '1',
      $type: 'TempHire.Model.StaffingResource, TempHire.Model',
      Id: resourceId,
      FirstName: 'Janet',
      LastName: 'Leverling',
      Summary: 'Sales representative',
      DateOfBirth: '1963-08-30',
      HireDate: '2010-02-01',
      RowVersion: 1,
      WorkExperience: [
        {
          $id: '2',
          $type: 'TempHire.Model.WorkExperienceItem, TempHire.Model',
          Id: jobId,
          StaffingResourceId: resourceId,
          From: '2005-08-04',
          To: '2009-12-21',
          Company: 'Colaca',
          PositionTitle: 'Sales representative',
          Location: 'Seattle WA',
          Description: 'Sales',
          RowVersion: 1,
        },
      ],
    },
  ];

  const originalFetch = config.fetch;
  let saved: { entities: Record<string, unknown>[] } | undefined;

  beforeEach(() => {
    saved = undefined;
    config.fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('SaveChanges')) {
        saved = JSON.parse(String(init?.body));
        return Response.json({ $id: '1', Entities: [], KeyMappings: [], DeletedKeys: [] });
      }
      return Response.json(queryResult);
    };
  });

  afterEach(() => {
    config.fetch = originalFetch;
    vi.unstubAllEnvs();
  });

  async function load() {
    const manager = new EntityManager({
      dataService: new DataService({ serviceName: 'api/resourcemgt', hasServerMetadata: false }),
      metadataStore,
    });
    const query = EntityQuery.from('StaffingResources').expand('workExperience');
    const [resource] = (await manager.executeQuery(query)).results as StaffingResource[];
    return { manager, resource, job: resource.workExperience[0] as WorkExperienceItem };
  }

  const day = (date: Date | null | undefined) =>
    date ? [date.getFullYear(), date.getMonth() + 1, date.getDate()] : date;

  for (const tz of ['America/Los_Angeles', 'UTC', 'Europe/Berlin', 'Pacific/Auckland']) {
    it(`shows the stored day and saves the day picked, in ${tz}`, async () => {
      // Node applies a changed TZ to the next Date it makes.
      vi.stubEnv('TZ', tz);

      const { manager, resource, job } = await load();

      expect(day(resource.dateOfBirth)).toEqual([1963, 8, 30]);
      expect(day(resource.hireDate)).toEqual([2010, 2, 1]);
      expect(day(job.from)).toEqual([2005, 8, 4]);
      expect(day(job.to)).toEqual([2009, 12, 21]);

      // A date picker sets local midnight on the day picked.
      resource.hireDate = new Date(2010, 1, 2);
      job.to = new Date(2009, 11, 22);
      await manager.saveChanges();

      const sent = Object.fromEntries(saved!.entities.map((e) => [e['Id'], e]));
      expect(sent[resourceId]).toMatchObject({ HireDate: '2010-02-02', DateOfBirth: '1963-08-30' });
      expect(sent[jobId]).toMatchObject({ From: '2005-08-04', To: '2009-12-22' });
    });
  }
});
