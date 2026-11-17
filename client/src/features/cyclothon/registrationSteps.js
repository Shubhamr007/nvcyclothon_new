import { RIDE_OPTIONS } from "./constants.js";

export function initialRideCategory(search) {
  const category = new URLSearchParams(search).get("route");
  return RIDE_OPTIONS.some((ride) => ride.distance === category) ? category : "";
}

export function registrationStepFields({ step, guardianRequired, organizationType, whatsappOptIn, whatsappUsePrimary }) {
  if (step === 0) return ["ride_category"];
  return [
    "full_name", "email", "phone_raw", "age", "city", "gender", "address_line1", "state", "postal_code",
    ...(guardianRequired ? ["guardian_name", "guardian_relationship", "guardian_email", "guardian_phone_raw"] : []),
    ...(organizationType !== "Individual" ? ["organization_name"] : []),
    ...(whatsappOptIn && !whatsappUsePrimary ? ["whatsapp_phone_raw"] : []),
  ];
}

export function invalidRegistrationStep(errors) {
  const names = Object.keys(errors);
  const reviewFields = ["waiver_accepted", "privacy_accepted", "t_shirt_size", "media_consent_accepted"];
  const field = names.find((name) => name === "ride_category") || names.find((name) => !reviewFields.includes(name)) || names[0];
  return { field, step: field === "ride_category" ? 0 : reviewFields.includes(field) ? 2 : 1 };
}
