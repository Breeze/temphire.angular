import type { Entity } from 'breeze-client';

/**
 * Entities in the order a list being edited shows them: sorted by the saved value of `property`,
 * with the new ones together at one end.  Not by the value as it is now, or a row would jump to
 * another place in the list while the user edits it.  A save makes the new values the saved ones, so
 * the whole list is in order again after it.
 *
 * `newOnes` says where the new ones go: `'last'`, in the order they were added, or `'first'`, the
 * one added last on top.
 */
export function inSavedOrder<T extends Entity, K extends keyof T & string>(
  entities: readonly T[],
  property: K,
  compare: (a: T[K], b: T[K]) => number,
  newOnes: 'first' | 'last',
): T[] {
  const isNew = (entity: T) => entity.entityAspect.entityState.isAdded();
  // `originalValues` has a property's saved value only once the property has been changed.
  const saved = (entity: T): T[K] => {
    const original: Record<string, unknown> = entity.entityAspect.originalValues;
    return (property in original ? original[property] : entity[property]) as T[K];
  };

  const added = entities.filter(isNew);
  const sorted = entities
    .filter((entity) => !isNew(entity))
    .sort((a, b) => compare(saved(a), saved(b)));
  return newOnes === 'first' ? [...added.reverse(), ...sorted] : [...sorted, ...added];
}
