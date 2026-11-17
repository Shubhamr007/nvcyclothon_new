// A partially entered age must never decide whether to mount guardian fields.
export function guardianRequiredForAge(age, { minAge = 5, maxAge = 100 } = {}) {
  return typeof age === 'number' && Number.isInteger(age) &&
    age >= Math.max(5, minAge ?? 5) && age <= Math.min(100, maxAge ?? 100) && age < 18;
}
