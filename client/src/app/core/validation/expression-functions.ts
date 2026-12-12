/**
 * Helper functions the validation metadata's expressions can call by name, to keep the rules
 * readable.  The server registers the same functions
 * (TempHire.Server/Validation/ExpressionFunctions.cs), so a rule gets the same answer on both
 * sides.
 *
 * Spread into the validation service's options, `provideValidation({ ...expressionFunctions })`,
 * by the app (`app.config.ts`) and by the tests that check the server's rules, which call these
 * functions.  Written as an `expressionScope` setting so that the validation editor finds them
 * (temphire.ivproj lists this file).
 */
export const expressionFunctions = {
  expressionScope: {
    // isUnique(items, selector?): whether no two items, or no two of the values the selector
    // picks from them, are the same (compared with ===).  "No two of a resource's addresses have
    // the same type" (ADDRESS_TYPES_DIFFERENT) becomes
    //   isUnique(store('Address').filter(a => a.staffingResourceId === model.id), a => a.addressTypeId)
    // instead of a map(...).every((type, i, types) => types.indexOf(type) === i) the reader has
    // to puzzle out.  Uniqueness within a collection is a common kind of rule, but the library
    // has no function for it (its `unique` validator compares a property with every entity of the
    // type in the store); this shows how an app adds its own.
    // <T> tells the validation editor what the selector gets, so it can offer its properties.
    isUnique: <T>(source: T[], selector?: (item: T) => unknown) =>
      source
        .map(selector || ((item) => item))
        .every((value, index, array) => array.indexOf(value) === index),
  },
};
