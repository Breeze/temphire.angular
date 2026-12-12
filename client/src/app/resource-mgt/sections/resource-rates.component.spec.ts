import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ModelValidationMetadataMap, ValidationService } from 'ideablade-validation';
import { provideValidation } from 'ideablade-validation/angular';
import { breezeEntityStore, breezeModelType, breezeValidator, installBreezeValidators } from 'ideablade-validation/breeze';
import { DataService, Entity, EntityManager, MetadataStore } from 'breeze-client';

import metadata from '../../../../metadata.json';
import rules from '../../../../../server/TempHire.Server/Validation/validation.metadata.json';
import { Rate, StaffingResource } from '../../core/model';
import { AppDialogService } from '../../core/services/dialog.service';
import { ResourceMgtUnitOfWork } from '../../core/services/resource-mgt-unit-of-work';
import { expressionFunctions } from '../../core/validation/expression-functions';
import { ResourceRatesComponent } from './resource-rates.component';

/**
 * A rate shows in the same field whether the resource is being viewed or edited, read-only while it
 * is viewed, like the fields of the other sections.  A number input parses and formats its text, so
 * this also checks that using the read-only field never writes to the rate.
 */
describe('ResourceRatesComponent', () => {
  function newManager() {
    const metadataStore = new MetadataStore();
    metadataStore.importMetadata(metadata);
    return new EntityManager({
      dataService: new DataService({ serviceName: 'api/resourcemgt', hasServerMetadata: false }),
      metadataStore,
    });
  }

  async function render(rates: Rate[], readOnly: boolean) {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideValidation({ modelTypeResolvers: [breezeModelType] }),
        { provide: AppDialogService, useValue: {} },
      ],
    });

    const fixture = TestBed.createComponent(ResourceRatesComponent);
    fixture.componentRef.setInput('staffingResource', { rates } as unknown as StaffingResource);
    fixture.componentRef.setInput('readOnly', readOnly);
    fixture.componentRef.setInput('unitOfWork', { changes: signal(0) } as unknown as ResourceMgtUnitOfWork);
    await fixture.whenStable();
    return fixture;
  }

  async function setUp(readOnly: boolean) {
    const rate = newManager().createEntity('Rate', {
      id: crypto.randomUUID(),
      staffingResourceId: crypto.randomUUID(),
      amount: 1100.5,
    }) as unknown as Rate;
    rate.entityAspect.setUnchanged();

    const fixture = await render([rate], readOnly);
    return { fixture, rate, input: fixture.nativeElement.querySelector('input') as HTMLInputElement };
  }

  it('shows the amount in a read-only field while viewing', async () => {
    const { input } = await setUp(true);

    expect(input.value).toBe('$1,100.50');
    expect(input.readOnly).toBe(true);
  });

  it('shows the amount in an editable field while editing', async () => {
    const { input } = await setUp(false);

    expect(input.value).toBe('$1,100.50');
    expect(input.readOnly).toBe(false);
  });

  it('leaves the rate unchanged when the user visits the read-only field', async () => {
    const { fixture, rate, input } = await setUp(true);

    input.dispatchEvent(new Event('focus'));
    input.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp', key: 'ArrowUp' }));
    input.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backspace', key: 'Backspace' }));
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();

    expect(rate.amount).toBe(1100.5);
    expect(rate.entityAspect.entityState.isUnchanged()).toBe(true);
  });

  it('shows "one per type" above the rows, until the rates have different types', async () => {
    const metadataStore = new MetadataStore();
    metadataStore.importMetadata(metadata);
    const manager = new EntityManager({
      dataService: new DataService({ serviceName: 'api/resourcemgt', hasServerMetadata: false }),
      metadataStore,
    });
    const serverRules = Object.fromEntries(
      Object.entries(rules).filter(([key]) => !key.startsWith('$')),
    ) as ModelValidationMetadataMap;
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideValidation({
          metadata: [serverRules],
          ...expressionFunctions,
          validators: [breezeValidator],
          modelTypeResolvers: [breezeModelType],
        }),
        { provide: AppDialogService, useValue: {} },
      ],
    });
    const service = TestBed.inject(ValidationService);
    installBreezeValidators(metadataStore, service);
    service.setEntityStore(breezeEntityStore(manager));

    // Without an address or a phone number: those rules are broken too, and show in their own lists.
    const resource = manager.createEntity('StaffingResource', { id: crypto.randomUUID() }) as Entity & { id: string };
    const addRate = (rateTypeId: string) =>
      manager.createEntity('Rate', { id: crypto.randomUUID(), rateTypeId, staffingResourceId: resource.id, amount: 100 });
    const hourly = crypto.randomUUID();
    addRate(hourly);
    const second = addRate(hourly);

    const fixture = TestBed.createComponent(ResourceRatesComponent);
    fixture.componentRef.setInput('staffingResource', resource as unknown as StaffingResource);
    fixture.componentRef.setInput('readOnly', false);
    fixture.componentRef.setInput('unitOfWork', { changes: signal(0) } as unknown as ResourceMgtUnitOfWork);
    const messages = async () => {
      await new Promise((resolve) => setTimeout(resolve, 50)); // the store's validation is coalesced
      await fixture.whenStable();
      return [...fixture.nativeElement.querySelectorAll('.rates > p-message')].map((m: Element) => m.textContent?.trim());
    };
    expect(await messages()).toEqual(['A staffing resource must have only one rate per type']);

    second.setProperty('rateTypeId', crypto.randomUUID());
    expect(await messages()).toEqual([]);
  });

  it('lists rates by type, with a new one last until it is saved', async () => {
    const manager = newManager();
    const rate = (displayName: string, sequence: number) => {
      const type = manager.createEntity('RateType', { id: crypto.randomUUID(), displayName, sequence });
      return manager.createEntity('Rate', {
        id: crypto.randomUUID(),
        staffingResourceId: crypto.randomUUID(),
        rateTypeId: type.getProperty('id'),
        amount: 10,
      }) as unknown as Rate;
    };
    const perWeek = rate('Per Week', 3);
    const perHour = rate('Per Hour', 1);
    perWeek.entityAspect.setUnchanged();
    perHour.entityAspect.setUnchanged();
    const rates = [perWeek, perHour, rate('Per Day', 2)];

    const fixture = await render(rates, false);

    const types = [...fixture.nativeElement.querySelectorAll('.rates__type')].map((e: Element) => e.textContent);
    expect(types).toEqual(['Per Hour', 'Per Week', 'Per Day']);
  });
});
