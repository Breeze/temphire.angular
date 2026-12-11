import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ModelValidationMetadataMap, ValidationService } from 'ideablade-validation';
import { provideValidation } from 'ideablade-validation/angular';
import { breezeEntityStore, breezeModelType, breezeValidator, installBreezeValidators } from 'ideablade-validation/breeze';
import { DataService, Entity, EntityManager, MetadataStore } from 'breeze-client';

import metadata from '../../../../metadata.json';
import rules from '../../../../../server/TempHire.Server/Validation/validation.metadata.json';
import { displayNameMetadata, setDisplayNames } from '../../core/model-display-names';
import { StaffingResource } from '../../core/model';
import { AppDialogService } from '../../core/services/dialog.service';
import { ResourceMgtUnitOfWork } from '../../core/services/resource-mgt-unit-of-work';
import { ResourceAddressListComponent } from './resource-address-list.component';
import { expressionFunctions } from '../../core/validation/expression-functions';

/**
 * Regression test: an address added after the type dialog closes must appear at once.
 *
 * The add finishes after an `await`, outside any event in the component, so with zoneless OnPush
 * change detection nothing re-rendered the list - the new address only showed up on the next event
 * in the section.  The section now derives its rows from the unit of work's `changes` signal.
 *
 * The entities are real Breeze entities built from the checked-in metadata, so `addresses` is a
 * real relation array that Breeze changes in place.  The model classes are not registered (Breeze
 * binds a class to one store per page), so `addAddress` is stood in for.
 */
describe('ResourceAddressListComponent', () => {
  function setUp() {
    const metadataStore = new MetadataStore();
    metadataStore.importMetadata(metadata);
    const manager = new EntityManager({
      dataService: new DataService({ serviceName: 'api/resourcemgt', hasServerMetadata: false }),
      metadataStore,
    });

    // The unit of work's `changes` signal, bumped from the manager's events as `UnitOfWork` does.
    const changes = signal(0);
    manager.entityChanged.subscribe(() => changes.update((count) => count + 1));
    const unitOfWork = {
      changes,
      addressTypes: { allInCache: () => [] },
      states: { allInCache: () => [] },
    };

    const resource = manager.createEntity('StaffingResource', {
      id: crypto.randomUUID(),
      firstName: 'Steven',
      lastName: 'Buchanan',
    }) as Entity & { id: string };
    const addAddressType = { id: crypto.randomUUID(), displayName: 'Work Address' };
    const staffingResource = Object.assign(resource, {
      addAddress: (type: { id: string }) =>
        manager.createEntity('Address', {
          id: crypto.randomUUID(),
          addressTypeId: type.id,
          staffingResourceId: resource.id,
        }),
    });

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        // The fields use the validation framework's form directives; entities supply their own type.
        provideValidation({ modelTypeResolvers: [breezeModelType] }),
        // The type dialog: resolves with the chosen type after the click handler has returned.
        { provide: AppDialogService, useValue: { open: () => Promise.resolve(addAddressType) } },
      ],
    });

    const fixture = TestBed.createComponent(ResourceAddressListComponent);
    fixture.componentRef.setInput(
      'staffingResource',
      staffingResource as unknown as StaffingResource,
    );
    fixture.componentRef.setInput('readOnly', false);
    fixture.componentRef.setInput('unitOfWork', unitOfWork as unknown as ResourceMgtUnitOfWork);

    const rows = () => fixture.nativeElement.querySelectorAll('.address').length;
    return { fixture, rows };
  }

  it('shows an address added after the type dialog, without another event', async () => {
    const { fixture, rows } = setUp();
    await fixture.whenStable();
    expect(rows()).toBe(0);

    await fixture.componentInstance.add();
    await fixture.whenStable();

    expect(rows()).toBe(1);
  });

  /**
   * The messages above the cards: the resource's errors of the `addresses` group, "at least one
   * address" and "one address per type", which is one message however many addresses share a type.
   * With the server's rules and the manager as the entity store, as on the resource screen.
   */
  describe('the address rules above the cards', () => {
    function setUpWithRules() {
      const metadataStore = new MetadataStore();
      metadataStore.importMetadata(metadata);
      setDisplayNames(metadataStore);
      const serverRules = Object.fromEntries(
        Object.entries(rules).filter(([key]) => !key.startsWith('$')),
      ) as ModelValidationMetadataMap;
      const manager = new EntityManager({
        dataService: new DataService({ serviceName: 'api/resourcemgt', hasServerMetadata: false }),
        metadataStore,
      });
      const changes = signal(0);
      manager.entityChanged.subscribe(() => changes.update((count) => count + 1));

      TestBed.configureTestingModule({
        providers: [
          provideZonelessChangeDetection(),
          provideValidation({
            metadata: [serverRules, displayNameMetadata(metadataStore)],
            ...expressionFunctions,
            validators: [breezeValidator],
            modelTypeResolvers: [breezeModelType],
          }),
          { provide: AppDialogService, useValue: { open: () => Promise.resolve(undefined) } },
        ],
      });
      const service = TestBed.inject(ValidationService);
      installBreezeValidators(metadataStore, service);
      service.setEntityStore(breezeEntityStore(manager));

      const resource = manager.createEntity('StaffingResource', {
        id: crypto.randomUUID(),
        firstName: 'Steven',
        lastName: 'Buchanan',
        summary: 'A summary.',
      }) as Entity & { id: string };
      const addAddress = (addressTypeId: string) =>
        manager.createEntity('Address', {
          id: crypto.randomUUID(),
          addressTypeId,
          staffingResourceId: resource.id,
          stateId: crypto.randomUUID(),
        });

      const fixture = TestBed.createComponent(ResourceAddressListComponent);
      fixture.componentRef.setInput('staffingResource', resource as unknown as StaffingResource);
      fixture.componentRef.setInput('readOnly', false);
      fixture.componentRef.setInput('unitOfWork', {
        changes,
        addressTypes: { allInCache: () => [] },
        states: { allInCache: () => [] },
      } as unknown as ResourceMgtUnitOfWork);

      const messages = async () => {
        await new Promise((resolve) => setTimeout(resolve, 50)); // the store's validation is coalesced
        await fixture.whenStable();
        return [...fixture.nativeElement.querySelectorAll('.addresses > p-message')].map((m: Element) => m.textContent?.trim());
      };
      return { addAddress, messages };
    }

    it('shows "at least one address" until there is one', async () => {
      const { addAddress, messages } = setUpWithRules();
      expect(await messages()).toEqual(['A staffing resource must have at least one address']);

      addAddress(crypto.randomUUID());
      expect(await messages()).toEqual([]);
    });

    it('shows "one per type" once, however many addresses share a type', async () => {
      const { addAddress, messages } = setUpWithRules();
      const home = crypto.randomUUID();
      addAddress(home);
      const second = addAddress(home);
      const third = addAddress(home);
      expect(await messages()).toEqual(['A staffing resource must have only one address per type']);

      third.entityAspect.setDeleted();
      expect(await messages()).toEqual(['A staffing resource must have only one address per type']);

      second.setProperty('addressTypeId', crypto.randomUUID());
      expect(await messages()).toEqual([]);
    });
  });
});
