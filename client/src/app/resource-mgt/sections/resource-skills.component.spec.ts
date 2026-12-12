import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ModelValidationMetadataMap, ValidationService } from 'ideablade-validation';
import { provideValidation } from 'ideablade-validation/angular';
import { breezeEntityStore, breezeModelType, breezeValidator, installBreezeValidators } from 'ideablade-validation/breeze';
import { DataService, Entity, EntityManager, MetadataStore } from 'breeze-client';

import metadata from '../../../../metadata.json';
import rules from '../../../../../server/TempHire.Server/Validation/validation.metadata.json';
import { StaffingResource } from '../../core/model';
import { ResourceMgtUnitOfWork } from '../../core/services/resource-mgt-unit-of-work';
import { expressionFunctions } from '../../core/validation/expression-functions';
import { ResourceSkillsComponent } from './resource-skills.component';

describe('ResourceSkillsComponent', () => {
  it('shows "each skill only once" above the rows, until the skills are different', async () => {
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
      ],
    });
    const service = TestBed.inject(ValidationService);
    installBreezeValidators(metadataStore, service);
    service.setEntityStore(breezeEntityStore(manager));

    // Without an address or a phone number: those rules are broken too, and show in their own lists.
    const resource = manager.createEntity('StaffingResource', { id: crypto.randomUUID() }) as Entity & { id: string };
    const addSkill = (description: string) =>
      manager.createEntity('Skill', { id: crypto.randomUUID(), staffingResourceId: resource.id, description });
    addSkill('SQL');
    const second = addSkill('sql');

    const fixture = TestBed.createComponent(ResourceSkillsComponent);
    fixture.componentRef.setInput('staffingResource', resource as unknown as StaffingResource);
    fixture.componentRef.setInput('readOnly', false);
    fixture.componentRef.setInput('unitOfWork', { changes: signal(0) } as unknown as ResourceMgtUnitOfWork);
    const messages = async () => {
      await new Promise((resolve) => setTimeout(resolve, 50)); // the store's validation is coalesced
      await fixture.whenStable();
      return [...fixture.nativeElement.querySelectorAll('.skills > p-message')].map((m: Element) => m.textContent?.trim());
    };
    expect(await messages()).toEqual(['A staffing resource must have each skill only once']);

    second.setProperty('description', 'C#');
    expect(await messages()).toEqual([]);
  });
});
