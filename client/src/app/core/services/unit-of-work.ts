import { Signal, computed, signal } from '@angular/core';
import { NotifyingEntityStore } from 'ideablade-validation';
import { breezeEntityStore } from 'ideablade-validation/breeze';
import {
  Entity,
  EntityAction,
  EntityManager,
  EntityState,
  SaveOptions,
} from 'breeze-client';

import { EntityManagerProvider } from './entity-manager-provider';
import { EntityCtor, Repository } from './repository';

/** What a unit of work tells its owner, the manager, which publishes it to the app. */
export interface UnitOfWorkCallbacks {
  /** Called after every successful save. */
  readonly onCommitted?: () => void;
  /** Called by every `refresh()`, once the unit of work is empty and before anything reloads. */
  readonly onRefreshed?: () => void;
}

/**
 * Port of Punch's `UnitOfWork` (`DomainServices/ResourceMgtUnitOfWork.cs` and its base).
 *
 * A unit of work owns exactly one Breeze `EntityManager`, which is where TempHire's "sandbox
 * editing" comes from: the search list and every read-only view share one unit of work, while each
 * resource being *edited* gets its own.  Cancelling an edit is then just
 * `manager.rejectChanges()` on that one sandbox, with no effect on anything else on screen.
 * That is exactly what `IUnitOfWorkManager<IResourceMgtUnitOfWork>.Get(key)` did in the WPF app,
 * keyed on `Guid.Empty` for the shared instance and on the resource id for a sandbox.
 *
 * **Signals and Breeze entities.**  Breeze entities are plain mutable objects, not signals, so
 * nothing reactive notices when `address.city` changes.  The unit of work bridges the two: it
 * listens to its manager's `entityChanged`, `hasChangesChanged` and `validationErrorsChanged` events
 * and bumps a counter signal, `changes`.  Anything derived from entity state - `hasChanges` below,
 * the toolbar's `canSave` - reads that counter inside a `computed`, and so re-evaluates whenever
 * an entity in this unit of work changes.  The WPF original got the same effect from
 * `EntityChangedMessage`.
 *
 * **An edit undone is no edit.**  Breeze marks an entity Modified on its first property change and
 * keeps it Modified when the user types the old value back.  The unit of work returns such an entity
 * to Unchanged (`unchangedIfReverted`), so Save and Cancel go back to disabled once every field holds
 * what was loaded again.
 */
export class UnitOfWork {
  protected readonly manager: EntityManager;

  /**
   * The live entities of this unit of work, as a validation entity store: what `store(type)` sees
   * in the validation rules, and what tells the forms that something changed.  The route's
   * validation service uses it for the unit of work it shows, and validates it continuously: the
   * errors that hold up a save (`ResourceMgtComponent`).
   */
  readonly entityStore: NotifyingEntityStore;

  private readonly changeCount = signal(0);

  /**
   * Bumped on every change to an entity in this unit of work: a property edit, a state change,
   * attach and detach, accept and reject, `clear()`, and a change to its validation errors.  Read it
   * in a `computed` to make entity-derived state reactive.
   */
  readonly changes: Signal<number> = this.changeCount.asReadonly();

  /** Whether anything is waiting to be saved - port of `IUnitOfWork.HasChanges`. */
  readonly hasChanges: Signal<boolean> = computed(() => {
    this.changeCount();
    return this.manager.hasChanges();
  });

  /**
   * @param serviceName the URL root of the server controller of the workspace this unit of work
   *   belongs to: its queries and its saves go there, and nowhere else.
   * @param callbacks called after every save and refresh, so the owner can publish them.  This is
   *   where Punch published `SavedMessage`: the manager announces them (`EventAggregator`).
   */
  constructor(
    protected readonly emProvider: EntityManagerProvider,
    serviceName: string,
    private readonly callbacks: UnitOfWorkCallbacks = {},
  ) {
    this.manager = emProvider.newManager(serviceName);
    this.entityStore = breezeEntityStore(this.manager);

    const bump = () => this.changeCount.update((count) => count + 1);
    this.manager.entityChanged.subscribe(bump);
    this.manager.hasChangesChanged.subscribe(bump);
    this.manager.validationErrorsChanged.subscribe(bump);

    this.manager.entityChanged.subscribe(({ entityAction, entity }) => {
      if (entityAction === EntityAction.PropertyChange && entity) unchangedIfReverted(entity);
    });
  }

  getChanges(): Entity[] {
    return this.manager.getChanges();
  }

  /** Port of `IUnitOfWork.CommitAsync`. */
  async commit(): Promise<Entity[]> {
    const saveOptions = new SaveOptions({ resourceName: 'SaveChanges' });
    const saveResult = await this.manager.saveChanges(null, saveOptions);

    this.callbacks.onCommitted?.();

    return saveResult.entities;
  }

  /** Port of `IUnitOfWork.Rollback`. */
  rollback(): void {
    this.manager.rejectChanges();
  }

  /**
   * Port of `IUnitOfWork.Clear` - drops everything and re-seeds the lookup entities.  Announces
   * nothing: the managers empty their shared units of work with it.  To reload what a screen shows,
   * use `refresh()`.
   */
  clear(): void {
    this.emProvider.clear(this.manager);
  }

  /**
   * Drops everything, unsaved changes included, for the caller to load again from the server.  As
   * after a save, what the shared units of work hold may be older than what is loaded next, so it is
   * announced and every manager drops its shared cache: no screen has to.
   */
  refresh(): void {
    this.clear();
    this.callbacks.onRefreshed?.();
  }

  protected createRepository<T extends Entity>(
    entityCtor: EntityCtor<T>,
    isCached = false,
  ): Repository<T> {
    return new Repository(this.manager, entityCtor, isCached);
  }
}

/**
 * Returns a Modified entity to Unchanged once none of its properties differs from its original value
 * any more.  Breeze's `getChangedProperties` does the comparing: dates by time, and complex and array
 * properties by their contents.  Each entity is judged on its own, so a resource whose fields are back
 * to their originals is Unchanged even while one of its addresses is still Modified (or Added), and
 * `hasChanges` stays true for that address.
 */
function unchangedIfReverted(entity: Entity): void {
  const aspect = entity.entityAspect;
  if (aspect.entityState === EntityState.Modified && aspect.getChangedProperties().length === 0) {
    aspect.setUnchanged();
  }
}
