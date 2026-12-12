import { DataService, EntityManager, MetadataStore } from 'breeze-client';

import metadata from '../../../metadata.json';
import { Skill, WorkExperienceItem } from './model';
import { inSavedOrder } from './saved-order';

/** The skills and the work experience: sorted by what is saved, so no row moves while it is edited. */
describe('inSavedOrder', () => {
  function setUp() {
    const metadataStore = new MetadataStore();
    metadataStore.importMetadata(metadata);
    const manager = new EntityManager({
      dataService: new DataService({ serviceName: 'api/resourcemgt', hasServerMetadata: false }),
      metadataStore,
    });
    const create = <T>(type: string, values: object) =>
      manager.createEntity(type, {
        id: crypto.randomUUID(),
        staffingResourceId: crypto.randomUUID(),
        ...values,
      }) as unknown as T;
    const newSkill = () => create<Skill>('Skill', {});
    const savedSkill = (description: string) => {
      const skill = create<Skill>('Skill', { description });
      skill.entityAspect.setUnchanged();
      return skill;
    };
    const newJob = (company: string) =>
      create<WorkExperienceItem>('WorkExperienceItem', { company, from: new Date() });
    const savedJob = (company: string, from: string) => {
      const job = create<WorkExperienceItem>('WorkExperienceItem', {
        company,
        from: new Date(`${from}T00:00:00`),
      });
      job.entityAspect.setUnchanged();
      return job;
    };
    return { newSkill, savedSkill, newJob, savedJob };
  }

  const descriptions = (skills: Skill[]) =>
    inSavedOrder(skills, 'description', (a, b) => (a ?? '').localeCompare(b ?? ''), 'last').map(
      (skill) => skill.description,
    );
  const companies = (jobs: WorkExperienceItem[]) =>
    inSavedOrder(jobs, 'from', (a, b) => b.getTime() - a.getTime(), 'first').map((job) => job.company);

  it('sorts saved entities', () => {
    const { savedSkill, savedJob } = setUp();

    expect(descriptions([savedSkill('SQL'), savedSkill('Excel'), savedSkill('Power BI')])).toEqual([
      'Excel',
      'Power BI',
      'SQL',
    ]);
    expect(companies([savedJob('Oldest', '1990-01-01'), savedJob('Latest', '2020-01-01')])).toEqual([
      'Latest',
      'Oldest',
    ]);
  });

  it('keeps new entities last, in the order they were added, whatever is typed', () => {
    const { newSkill, savedSkill } = setUp();
    const first = newSkill();
    const second = newSkill();
    const skills = [savedSkill('SQL'), savedSkill('Excel'), first, second];

    first.description = 'z';
    second.description = 'Access';

    expect(descriptions(skills)).toEqual(['Excel', 'SQL', 'z', 'Access']);
  });

  it('keeps new entities first, the one added last on top, whatever their date', () => {
    const { newJob, savedJob } = setUp();
    const first = newJob('Added first');
    const second = newJob('Added second');
    const jobs = [savedJob('Saved', '2020-01-01'), first, second];

    second.from = new Date('1980-01-01T00:00:00');

    expect(companies(jobs)).toEqual(['Added second', 'Added first', 'Saved']);
  });

  it('keeps a changed entity in place until it is saved', () => {
    const { savedJob } = setUp();
    const latest = savedJob('Latest', '2020-01-01');
    const jobs = [savedJob('Oldest', '1990-01-01'), latest];

    latest.from = new Date('1985-01-01T00:00:00');
    latest.from = new Date('1980-01-01T00:00:00');
    expect(companies(jobs)).toEqual(['Latest', 'Oldest']);

    latest.entityAspect.acceptChanges();
    expect(companies(jobs)).toEqual(['Oldest', 'Latest']);
  });
});
