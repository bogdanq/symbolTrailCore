/** Разделители принадлежат layout; содержимое полей остаётся неизменным. */
export function metadataFields(
  ...fields: readonly (string | number | undefined)[]
): string {
  return fields
    .filter((field) => field !== undefined && field !== "")
    .join(" ");
}
