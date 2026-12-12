import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideValidation } from 'ideablade-validation/angular';
import { breezeModelType } from 'ideablade-validation/breeze';
import { DataService, EntityManager, MetadataStore } from 'breeze-client';

import metadata from '../../../../metadata.json';
import { Rate, StaffingResource } from '../../core/model';
import { AppDialogService } from '../../core/services/dialog.service';
import { ResourceMgtUnitOfWork } from '../../core/services/resource-mgt-unit-of-work';
import { ResourceRatesComponent } from './resource-rates.component';

/**
 * A rate shows in the same field whether the resource is being viewed or edited, read-only while it
 * is viewed, like the fields of the other sections.  A number input parses and formats its text, so
 * this also checks that using the read-only field never writes to the rate.
 */
describe('ResourceRatesComponent', () => {
  async function setUp(readOnly: boolean) {
    const metadataStore = new MetadataStore();
    metadataStore.importMetadata(metadata);
    const manager = new EntityManager({
      dataService: new DataService({ serviceName: 'api/resourcemgt', hasServerMetadata: false }),
      metadataStore,
    });
    const rate = manager.createEntity('Rate', {
      id: crypto.randomUUID(),
      staffingResourceId: crypto.randomUUID(),
      amount: 1100.5,
    }) as unknown as Rate;
    rate.entityAspect.setUnchanged();

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideValidation({ modelTypeResolvers: [breezeModelType] }),
        { provide: AppDialogService, useValue: {} },
      ],
    });

    const fixture = TestBed.createComponent(ResourceRatesComponent);
    fixture.componentRef.setInput('staffingResource', { rates: [rate] } as unknown as StaffingResource);
    fixture.componentRef.setInput('readOnly', readOnly);
    fixture.componentRef.setInput('unitOfWork', { changes: signal(0) } as unknown as ResourceMgtUnitOfWork);
    await fixture.whenStable();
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
});
