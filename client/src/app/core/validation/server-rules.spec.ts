import { ModelValidationMetadataMap, createValidationService } from 'ideablade-validation';
import {
  breezeEntityStore,
  breezeValidator,
  installBreezeValidators,
} from 'ideablade-validation/breeze';
import { DataService, Entity, EntityManager, MetadataStore } from 'breeze-client';

import metadata from '../../../../metadata.json';
import rules from '../../../../../server/TempHire.Server/Validation/validation.metadata.json';
import { displayNameMetadata, setDisplayNames } from '../model-display-names';
import { expressionFunctions } from './expression-functions';

/**
 * The server's validation metadata, as the client uses it: installed into Breeze next to Breeze's
 * own rules, with Breeze's display names, and evaluated against the entities in an `EntityManager`.
 * This is what `EntityManagerProvider` sets up at sign-in, with the rules file the server serves.
 *
 * The entities are real Breeze entities built from the checked-in metadata.  The model classes are
 * not registered (Breeze binds a class to one store per page).
 */
describe('the server validation rules on the client', () => {
  const EMPTY_GUID = '00000000-0000-0000-0000-000000000000';

  function setUp() {
    const metadataStore = new MetadataStore();
    metadataStore.importMetadata(metadata);
    setDisplayNames(metadataStore);

    // What ValidationController serves: the file without its `$` keys.
    const serverRules = Object.fromEntries(
      Object.entries(rules).filter(([key]) => !key.startsWith('$')),
    ) as ModelValidationMetadataMap;
    const manager = new EntityManager({
      dataService: new DataService({ serviceName: 'api/resourcemgt', hasServerMetadata: false }),
      metadataStore,
    });

    // A service whose entity store is the manager's entities, as a unit of work's is.
    const service = createValidationService({
      metadata: [serverRules, displayNameMetadata(metadataStore)],
      ...expressionFunctions,
      validators: [breezeValidator],
      entityStore: breezeEntityStore(manager),
    });
    installBreezeValidators(metadataStore, service);

    const resource = manager.createEntity('StaffingResource', {
      id: crypto.randomUUID(),
      firstName: 'Nancy',
      lastName: 'Davolio',
      summary: 'A summary.',
    }) as Entity & { id: string };

    const addAddress = (values: Record<string, unknown> = {}) =>
      manager.createEntity('Address', {
        id: crypto.randomUUID(),
        staffingResourceId: resource.id,
        stateId: crypto.randomUUID(),
        ...values,
      });
    const addPhoneNumber = () =>
      manager.createEntity('PhoneNumber', {
        id: crypto.randomUUID(),
        staffingResourceId: resource.id,
      });
    const ruleIds = () => service.validateModelSync(resource, 'StaffingResource').map((e) => e.id);

    return { manager, service, resource, addAddress, addPhoneNumber, ruleIds };
  }

  it('wants a resource at least 18 years old when hired, and reports it on both dates', () => {
    const { resource, addAddress, addPhoneNumber, service } = setUp();
    addAddress();
    addPhoneNumber();
    resource.setProperty('dateOfBirth', new Date(2000, 4, 15));
    const ids = (hireDate: Date) => {
      resource.setProperty('hireDate', hireDate);
      return service.validateModelSync(resource, 'StaffingResource').map((e) => [e.id, e.errorMessage, e.propertyNames]);
    };

    const tooYoung = [['ADULT_WHEN_HIRED', 'A staffing resource must be at least 18 years old when hired', ['dateOfBirth', 'hireDate']]];
    expect(ids(new Date(2000, 5, 5))).toEqual(tooYoung); // three weeks old
    expect(ids(new Date(2018, 4, 14))).toEqual(tooYoung); // the day before the 18th birthday
    expect(ids(new Date(2018, 4, 15))).toEqual([]); // the 18th birthday
    expect(ids(new Date(2030, 0, 1))).toEqual([]);
  });

  it('wants a date of birth once there is a hire date, and reports it on the date of birth', () => {
    const { resource, addAddress, addPhoneNumber, service } = setUp();
    addAddress();
    addPhoneNumber();
    const errors = () =>
      service
        .validateModelSync(resource, 'StaffingResource')
        .map((e) => [e.id, e.errorMessage, e.propertyNames]);

    expect(errors()).toEqual([]); // neither date

    resource.setProperty('hireDate', new Date(2020, 0, 6));
    expect(errors()).toEqual([
      [
        'DATE_OF_BIRTH_REQUIRED_WITH_HIRE_DATE',
        'Date of birth is required if Hire date is specified.',
        ['dateOfBirth'],
      ],
    ]);

    resource.setProperty('dateOfBirth', new Date(1990, 2, 14));
    expect(errors()).toEqual([]);

    resource.setProperty('hireDate', null);
    expect(errors()).toEqual([]); // a date of birth alone is fine
  });

  it('wants a plausible date of birth: not in the future, not more than 123 years ago', () => {
    const { resource, addAddress, addPhoneNumber, ruleIds } = setUp();
    addAddress();
    addPhoneNumber();
    const today = new Date();
    const yearsAgo = (years: number, days = 0) =>
      new Date(today.getFullYear() - years, today.getMonth(), today.getDate() - days);
    const idsFor = (dateOfBirth: Date) => {
      resource.setProperty('dateOfBirth', dateOfBirth);
      return ruleIds();
    };

    expect(idsFor(yearsAgo(0, -1))).toEqual(['PLAUSIBLE_DATE_OF_BIRTH']); // tomorrow
    expect(idsFor(yearsAgo(0))).toEqual([]); // today
    expect(idsFor(yearsAgo(40))).toEqual([]);
    expect(idsFor(yearsAgo(123))).toEqual([]); // the oldest still plausible
    expect(idsFor(yearsAgo(123, 1))).toEqual(['PLAUSIBLE_DATE_OF_BIRTH']);
  });

  it('wants a new resource to have an address and a phone number', () => {
    const { addAddress, addPhoneNumber, ruleIds } = setUp();
    expect(ruleIds()).toEqual(['ADDRESS_REQUIRED', 'PHONE_NUMBER_REQUIRED']);

    addAddress();
    expect(ruleIds()).toEqual(['PHONE_NUMBER_REQUIRED']);

    addPhoneNumber();
    expect(ruleIds()).toEqual([]);
  });

  it('notices when the last address is deleted', () => {
    const { addAddress, addPhoneNumber, ruleIds } = setUp();
    const address = addAddress();
    addPhoneNumber();
    expect(ruleIds()).toEqual([]);

    address.entityAspect.setDeleted();
    expect(ruleIds()).toEqual(['ADDRESS_REQUIRED']);
  });

  describe('one address, one phone number and one rate of each type', () => {
    const HOME = crypto.randomUUID();
    const WORK = crypto.randomUUID();

    it("is a rule on the resource, about its own addresses, in the addresses group", () => {
      const { service, manager, resource, addAddress, addPhoneNumber } = setUp();
      const errorsOf = (model: Entity) =>
        service.validateModelSync(model, 'StaffingResource').map((e) => [e.id, e.group, e.errorMessage]);
      addAddress({ addressTypeId: HOME });
      const second = addAddress({ addressTypeId: HOME });
      addPhoneNumber();

      expect(errorsOf(resource)).toEqual([
        ['ADDRESS_TYPES_DIFFERENT', 'addresses', 'A staffing resource must have only one address per type'],
      ]);

      second.setProperty('addressTypeId', WORK);
      expect(errorsOf(resource)).toEqual([]);

      // A deleted address no longer counts.
      second.setProperty('addressTypeId', HOME);
      second.entityAspect.setDeleted();
      expect(errorsOf(resource)).toEqual([]);

      // Another resource's Home address is not a second one of this resource's.
      const other = manager.createEntity('StaffingResource', { id: crypto.randomUUID(), firstName: 'Ann', lastName: 'Lee' }) as Entity & { id: string };
      manager.createEntity('Address', { id: crypto.randomUUID(), staffingResourceId: other.id, addressTypeId: HOME });
      expect(errorsOf(resource)).toEqual([]);
    });

    it('is a rule on the resource about its phone numbers too, in the phoneNumbers group', () => {
      const { service, manager, resource, addAddress } = setUp();
      addAddress();
      const addPhone = (phoneNumberTypeId: string) =>
        manager.createEntity('PhoneNumber', { id: crypto.randomUUID(), staffingResourceId: resource.id, phoneNumberTypeId });
      addPhone(HOME);
      addPhone(HOME);

      expect(service.validateModelSync(resource, 'StaffingResource').map((e) => [e.id, e.group, e.errorMessage])).toEqual([
        ['PHONE_NUMBER_TYPES_DIFFERENT', 'phoneNumbers', 'A staffing resource must have only one phone number per type'],
      ]);
    });

    it('is a rule on the resource about its rates too, in the rates group', () => {
      const { service, manager, resource, addAddress, addPhoneNumber } = setUp();
      addAddress();
      addPhoneNumber();
      const addRate = (rateTypeId: string) =>
        manager.createEntity('Rate', { id: crypto.randomUUID(), staffingResourceId: resource.id, rateTypeId });
      addRate(HOME);
      const second = addRate(HOME);
      const errors = () => service.validateModelSync(resource, 'StaffingResource').map((e) => [e.id, e.group, e.errorMessage]);

      expect(errors()).toEqual([
        ['RATE_TYPES_DIFFERENT', 'rates', 'A staffing resource must have only one rate per type'],
      ]);

      second.setProperty('rateTypeId', WORK);
      expect(errors()).toEqual([]);
    });

    it("puts the resource's other address and phone number rules in the same groups", () => {
      const { service, resource } = setUp();
      expect(service.validateModelSync(resource, 'StaffingResource').map((e) => [e.id, e.group])).toEqual([
        ['ADDRESS_REQUIRED', 'addresses'],
        ['PHONE_NUMBER_REQUIRED', 'phoneNumbers'],
      ]);
    });
  });

  it('wants each skill only once, whatever its case or the spaces around it, in the skills group', () => {
    const { service, manager, resource, addAddress, addPhoneNumber } = setUp();
    addAddress();
    addPhoneNumber();
    const addSkill = (staffingResourceId: string, description?: string) =>
      manager.createEntity('Skill', { id: crypto.randomUUID(), staffingResourceId, description });
    const errors = () =>
      service.validateModelSync(resource, 'StaffingResource').map((e) => [e.id, e.group, e.errorMessage]);
    const twice = [['SKILLS_DIFFERENT', 'skills', 'A staffing resource must have each skill only once']];

    addSkill(resource.id, 'SQL');
    const second = addSkill(resource.id, 'SQL');
    expect(errors()).toEqual(twice);
    second.setProperty('description', ' sql ');
    expect(errors()).toEqual(twice);
    second.setProperty('description', 'SQL Server');
    expect(errors()).toEqual([]);

    // New skills, still empty, are not the same skill; nor is another resource's skill a second one.
    addSkill(resource.id);
    addSkill(resource.id);
    const other = manager.createEntity('StaffingResource', { id: crypto.randomUUID() }) as Entity & { id: string };
    addSkill(other.id, 'SQL');
    expect(errors()).toEqual([]);
  });

  it('has Breeze check a property rule, named by Breeze display name', () => {
    const { addAddress } = setUp();
    const address = addAddress({ stateId: EMPTY_GUID });

    // Attaching validated the new address; the installed rule reported on its property.
    expect(address.entityAspect.getValidationErrors('stateId').map((e) => e.errorMessage)).toEqual([
      "'State' is required",
    ]);

    address.setProperty('stateId', crypto.randomUUID());
    expect(address.entityAspect.getValidationErrors('stateId')).toEqual([]);
  });

  describe('field formats', () => {
    /** The messages of the validation metadata's rules about one property (Breeze's own left out). */
    function messagesFor(entityType: string, values: Record<string, unknown>, property: string) {
      const { manager, resource, service } = setUp();
      const entity = manager.createEntity(entityType, {
        id: crypto.randomUUID(),
        staffingResourceId: resource.id,
        ...values,
      });
      return service
        .validateModelSync(entity, entityType, { ruleFilter: ({ validator }) => validator !== 'breeze' })
        .filter((e) => e.isFor(property))
        .map((e) => e.errorMessage);
    }

    it('wants a U.S. ZIP code', () => {
      expect(messagesFor('Address', { zipcode: '98101' }, 'zipcode')).toEqual([]);
      expect(messagesFor('Address', { zipcode: '98101-1234' }, 'zipcode')).toEqual([]);
      expect(messagesFor('Address', { zipcode: 'SW1 8JR' }, 'zipcode')).toEqual([
        "'Zipcode' must be a U.S. ZIP code, like 98101 or 98101-1234",
      ]);
    });

    it('wants a U.S. phone number, in any of the common formats', () => {
      // The same cases as the server's SaveRulesTests and the .ivproj's regexTests.
      const common = [
        '2065551234',
        '206-555-1234',
        '206.555.1234',
        '206 555 1234',
        '(206) 555-1234',
        '(206)555-1234',
        '12065551234',
        '+12065551234',
        '1-206-555-1234',
        '1.206.555.1234',
        '+1 206 555 1234',
        '+1 (206) 555-1234',
      ];
      for (const number of common) {
        expect(messagesFor('PhoneNumber', { number }, 'number'), number).toEqual([]);
      }

      const others = [
        '555-1234',
        '206-555-123',
        '206-555-12345',
        '22065551234',
        '206-555.1234',
        '(206 555-1234',
        '(206) 555 1234',
        '206-555-1234 x12',
        ' 206-555-1234',
      ];
      for (const number of others) {
        expect(messagesFor('PhoneNumber', { number }, 'number'), number).toEqual([
          "'Phone number' must be a U.S. phone number, like (206) 555-1234",
        ]);
      }
    });

    it('wants a number the North American Numbering Plan can have', () => {
      // The same cases as the server's SaveRulesTests and the .ivproj's regexTests.
      const possible = [
        '(800) 555-1234', // toll-free
        '(959) 555-1234', // an area code in use, although 959 is a reserved exchange
        '(212) 555-0123', // the fictional 555-0100 to 555-0199
        '(206) 555-1212', // directory assistance
        '(206) 201-1234', // 0 or 1 in the middle of an exchange
        '(787) 976-1234', // Puerto Rico
        '+1 340-555-1234', // the U.S. Virgin Islands
      ];
      for (const number of possible) {
        expect(messagesFor('PhoneNumber', { number }, 'number'), number).toEqual([]);
      }

      const impossible = [
        '(106) 555-1234', // area codes start with 2-9
        '(006) 555-1234',
        '(911) 555-1234', // N11 service codes
        '(411) 555-1234',
        '(292) 555-1234', // N9X, reserved for expanding the plan
        '(999) 555-1234',
        '(375) 555-1234', // reserved blocks 37X and 96X
        '(965) 555-1234',
        '(950) 555-1234',
        '(206) 155-1234', // exchanges start with 2-9
        '(206) 055-1234',
        '(206) 411-1234', // N11 service codes
        '(206) 911-1234',
        '(206) 950-1234', // carrier access
        '(206) 958-1234', // plant test
        '(206) 959-1234',
        '1-106-555-1234',
        '1206555123', // a leading 1 isn't a country code when the rest is 9 digits
        '+1 (911) 555-1234',
        '2069111234',
      ];
      for (const number of impossible) {
        expect(messagesFor('PhoneNumber', { number }, 'number'), number).toEqual([
          "'Phone number' must be a U.S. phone number, like (206) 555-1234",
        ]);
      }
    });

    it('leaves invalid dates to Breeze, which has a date rule for every date property', () => {
      const { manager, resource, service } = setUp();
      // A start date after the dates of birth below; Breeze's default, 1 January 1900, is before them.
      const item = manager.createEntity('WorkExperienceItem', {
        id: crypto.randomUUID(),
        staffingResourceId: resource.id,
        from: new Date(2015, 0, 1),
      });
      const dateErrors = (entity: Entity, entityType: string, property: string, value: unknown) => {
        entity.setProperty(property, value);
        return service
          .validateModelSync(entity, entityType)
          .filter((e) => e.isFor(property) && e.errorMessage.includes('date'))
          .map((e) => e.errorMessage);
      };

      for (const [entity, entityType, property, displayName] of [
        [resource, 'StaffingResource', 'dateOfBirth', 'Date of birth'],
        [resource, 'StaffingResource', 'hireDate', 'Hire date'],
        [item, 'WorkExperienceItem', 'from', 'From'],
        [item, 'WorkExperienceItem', 'to', 'To'],
      ] as const) {
        expect(dateErrors(entity, entityType, property, new Date(1990, 0, 1)), property).toEqual([]);
        // One message for a bad date, Breeze's, not a second one from the rules file.
        expect(dateErrors(entity, entityType, property, new Date(Number.NaN)), property).toEqual([
          `'${displayName}' must be a date`,
        ]);
      }
    });

    it('wants a valid amount', () => {
      expect(messagesFor('Rate', { amount: 125.5 }, 'amount')).toEqual([]);
      expect(messagesFor('Rate', { amount: 'lots' }, 'amount')).toContain("'Rate' must be a valid amount");
    });

    it('wants an amount with at most two decimal places', () => {
      // 0.29 and 1234567.89 are not exact as doubles: the rule allows for that.
      for (const amount of [125, 125.5, 125.55, 0.29, 1234567.89]) {
        expect(messagesFor('Rate', { amount }, 'amount'), String(amount)).toEqual([]);
      }
      for (const amount of [12.345, 0.001, 99.999]) {
        expect(messagesFor('Rate', { amount }, 'amount'), String(amount)).toEqual([
          "Rate can't have more than two decimal places",
        ]);
      }
    });
  });

  describe('work experience', () => {
    const today = new Date();
    const daysAgo = (days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);
    const yearsAgo = (years: number, days = 0) =>
      new Date(today.getFullYear() - years, today.getMonth(), today.getDate() - days);

    /** A resource with an address and a phone number, and a job of its, `from` to `to`. */
    function withJob(from: Date | null, to: Date | null = null) {
      const context = setUp();
      context.addAddress();
      context.addPhoneNumber();
      const job = context.manager.createEntity('WorkExperienceItem', {
        id: crypto.randomUUID(),
        staffingResourceId: context.resource.id,
        positionTitle: 'Analyst',
        company: 'Bluewater',
        location: 'Seattle',
        description: 'Reports',
        from,
        to,
      }) as Entity;
      const jobErrors = () =>
        context.service.validateModelSync(job, 'WorkExperienceItem').map((e) => [e.id, e.propertyNames]);
      return { ...context, job, jobErrors };
    }

    it('wants a start date, but no end date while it is the current job', () => {
      const { job, jobErrors } = withJob(daysAgo(30));
      expect(jobErrors()).toEqual([]);

      job.setProperty('from', null);
      expect(job.entityAspect.getValidationErrors('from').map((e) => e.errorMessage)).toEqual([
        "'From' is required",
      ]);
    });

    it('wants a job to end after it starts', () => {
      const { job, jobErrors } = withJob(daysAgo(30), daysAgo(31));
      const endsBeforeStart = [['WORK_EXPERIENCE_ENDS_AFTER_START', ['from', 'to']]];
      expect(jobErrors()).toEqual(endsBeforeStart);

      job.setProperty('to', daysAgo(30)); // the same day
      expect(jobErrors()).toEqual(endsBeforeStart);

      job.setProperty('to', daysAgo(29));
      expect(jobErrors()).toEqual([]);
    });

    it('keeps a job out of the future', () => {
      const { job, jobErrors } = withJob(daysAgo(-1));
      expect(jobErrors()).toEqual([['PLAUSIBLE_WORK_START', ['from']]]);

      job.setProperty('from', daysAgo(10));
      job.setProperty('to', daysAgo(-1));
      expect(jobErrors()).toEqual([['WORK_END_NOT_IN_FUTURE', ['to']]]);

      job.setProperty('to', daysAgo(0)); // ended today
      expect(jobErrors()).toEqual([]);
    });

    it('without a date of birth, goes back no more than 123 years', () => {
      const { job, jobErrors } = withJob(yearsAgo(123));
      expect(jobErrors()).toEqual([]);

      job.setProperty('from', yearsAgo(123, 1));
      expect(jobErrors()).toEqual([['PLAUSIBLE_WORK_START', ['from']]]);
    });

    it('does not start before the date of birth, reported on both sides', () => {
      const { resource, job, jobErrors, ruleIds } = withJob(new Date(2010, 0, 1), new Date(2012, 0, 1));
      resource.setProperty('dateOfBirth', new Date(1990, 4, 15));
      expect(jobErrors()).toEqual([]);
      expect(ruleIds()).toEqual([]);

      // The job moved before the date of birth: on its From, and on the date of birth.
      job.setProperty('from', new Date(1990, 4, 14));
      expect(jobErrors()).toEqual([['WORK_EXPERIENCE_STARTS_AFTER_BIRTH', ['from']]]);
      expect(ruleIds()).toEqual(['BORN_BEFORE_WORK_EXPERIENCE']);

      job.setProperty('from', new Date(1990, 4, 15)); // born that day: fine
      expect(jobErrors()).toEqual([]);
      expect(ruleIds()).toEqual([]);

      // The date of birth moved after the job's start, the job unchanged.
      resource.setProperty('dateOfBirth', new Date(1991, 0, 1));
      expect(ruleIds()).toEqual(['BORN_BEFORE_WORK_EXPERIENCE']);
      expect(jobErrors()).toEqual([['WORK_EXPERIENCE_STARTS_AFTER_BIRTH', ['from']]]);

      // A new job with no start date yet is not before anything (in JavaScript, null < a date).
      job.setProperty('from', null);
      expect(ruleIds()).toEqual([]);

      // A deleted job no longer counts.
      job.setProperty('from', new Date(1990, 0, 1));
      expect(ruleIds()).toEqual(['BORN_BEFORE_WORK_EXPERIENCE']);
      job.entityAspect.setDeleted();
      expect(ruleIds()).toEqual([]);
    });
  });

  it('uses the display name overrides', () => {
    const { manager, resource } = setUp();
    const rate = manager.createEntity('Rate', {
      id: crypto.randomUUID(),
      staffingResourceId: resource.id,
      amount: -1,
    });

    expect(rate.entityAspect.getValidationErrors('amount').map((e) => e.errorMessage)).toEqual([
      'Rate must not be negative',
    ]);
  });

  it('stops a save that breaks a rule before it leaves the client', async () => {
    const { manager } = setUp();

    const error = await manager.saveChanges().then(
      () => undefined,
      (e: { entityErrors?: { errorMessage: string }[] }) => e,
    );

    expect(error?.entityErrors?.map((e) => e.errorMessage)).toContain(
      'A staffing resource must have at least one address; A staffing resource must have at least one phone number',
    );
  });
});
