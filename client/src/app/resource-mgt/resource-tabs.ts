import type { ValidationError } from 'ideablade-validation';

/**
 * The detail screen's tabs, and which of them shows each validation error.
 *
 * The tabs mark the ones with errors to show, so a problem on a tab the user is not looking at
 * does not have to be hunted for.  The marks come from the entities, not from the fields, so they
 * don't depend on which tab's fields are on screen.  Which
 * tab an error belongs to follows from the type of the entity it is about, and for the resource's
 * own rules from the group of the rule.  `resource-tabs.spec.ts` checks that every entity type and
 * every rule of the resource is placed, so a new one cannot quietly end up with no mark anywhere.
 */
export type ResourceTab = 'contact' | 'rates' | 'work' | 'skills';

export interface ResourceTabInfo {
  readonly value: ResourceTab;
  readonly label: string;
}

/** In the order of the WPF sections' `Index`: see `ResourceDetailComponent`. */
export const RESOURCE_TABS: readonly ResourceTabInfo[] = [
  { value: 'contact', label: 'Contact Information' },
  { value: 'rates', label: 'Rates' },
  { value: 'work', label: 'Work Experience' },
  { value: 'skills', label: 'Skills' },
];

/**
 * The tab that shows the errors of each entity type.  `null`: not on a tab.  The resource's own
 * fields are in the summary above the tabs, which is always in view (its rules are placed by group,
 * below), and the lookups are read-only.
 */
export const TAB_OF_ENTITY_TYPE: Readonly<Record<string, ResourceTab | null>> = {
  StaffingResource: null,
  Address: 'contact',
  PhoneNumber: 'contact',
  Rate: 'rates',
  WorkExperienceItem: 'work',
  Skill: 'skills',
  AddressType: null,
  PhoneNumberType: null,
  RateType: null,
  State: null,
};

/**
 * The groups of the resource's rules about its related entities (in the validation metadata),
 * shown with those entities' lists rather than in the summary.  A new rule in one of these groups
 * needs nothing here.  The resource's rules without a group are about its own fields, in the
 * summary.
 */
export const RESOURCE_RULE_GROUPS_ON_TABS: Readonly<Record<string, ResourceTab>> = {
  addresses: 'contact',
  phoneNumbers: 'contact',
  rates: 'rates',
  skills: 'skills',
};

/** The tab that shows `error`, or `null` when it is shown above the tabs. */
export function tabOf(error: ValidationError): ResourceTab | null {
  if (error.modelType === 'StaffingResource') {
    return (error.group && RESOURCE_RULE_GROUPS_ON_TABS[error.group]) || null;
  }
  return TAB_OF_ENTITY_TYPE[error.modelType] ?? null;
}

/** How many of `errors` each tab shows. */
export function countByTab(errors: readonly ValidationError[]): Record<ResourceTab, number> {
  const counts: Record<ResourceTab, number> = { contact: 0, rates: 0, work: 0, skills: 0 };
  for (const error of errors) {
    const tab = tabOf(error);
    if (tab) {
      counts[tab]++;
    }
  }
  return counts;
}

/**
 * The "Not saved" message for `errors`: how many problems, and where.
 *
 * - All on one tab: "3 problems need fixing, on the Rates tab."
 * - In more than one place, each with its count, so the numbers add up: "6 problems need fixing:
 *   1 above the tabs, 4 on the Contact Information tab and 1 on the Work Experience tab."  The
 *   first version named only the tabs, which read as if all six were on them.
 * - All above the tabs (the resource's own fields, always in view): no place.
 */
export function describeProblems(errors: readonly ValidationError[]): string {
  const counts = countByTab(errors);
  const onTabs = RESOURCE_TABS.filter((tab) => counts[tab.value] > 0).map((tab) => ({
    count: counts[tab.value],
    place: `on the ${tab.label} tab`,
  }));
  const aboveTabs = errors.length - onTabs.reduce((sum, p) => sum + p.count, 0);
  const places = [...(aboveTabs > 0 ? [{ count: aboveTabs, place: 'above the tabs' }] : []), ...onTabs];

  const problems = errors.length === 1 ? 'One problem needs fixing' : `${errors.length} problems need fixing`;
  const where =
    places.length > 1
      ? `: ${joinAnd(places.map((p) => `${p.count} ${p.place}`))}`
      : onTabs.length === 1
        ? `, ${onTabs[0].place}`
        : '';
  return `${problems}${where}. ${errors.length === 1 ? 'It is' : 'They are'} highlighted.`;
}

/** "a", "a and b", "a, b and c". */
function joinAnd(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}
