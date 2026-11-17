import { RIDE_OPTIONS } from "./constants.js";

export function getMergedRideOptions(customCategories, earlyBirdEnabled = true, registrationAvailability = null) {
  return RIDE_OPTIONS.map((staticOption) => {
    const custom = customCategories?.[staticOption.distance] || {};

    const minAge = custom.min_age === undefined ? (staticOption.minAge ?? null) : custom.min_age === null || custom.min_age === "" ? null : Number(custom.min_age);
    const maxAge = custom.max_age === undefined ? (staticOption.maxAge ?? null) : custom.max_age === null || custom.max_age === "" ? null : Number(custom.max_age);
    const capacity = custom.capacity ? Number(custom.capacity) : staticOption.capacity;
    const live = registrationAvailability?.categories?.[staticOption.distance];

    const defaultEb =
      staticOption.distance === "60 Km Road Challenge" ? 89900 :
      staticOption.distance === "30 Km MTB Challenge" ? 79900 :
      staticOption.distance === "10 Km Green Ride" ? 39900 : 29900;
    const defaultReg =
      staticOption.distance === "60 Km Road Challenge" ? 109900 :
      staticOption.distance === "30 Km MTB Challenge" ? 99900 :
      staticOption.distance === "10 Km Green Ride" ? 49900 : 29900;
    const defaultLw =
      staticOption.distance === "60 Km Road Challenge" ? 129900 :
      staticOption.distance === "30 Km MTB Challenge" ? 119900 :
      staticOption.distance === "10 Km Green Ride" ? 59900 : 29900;

    const earlyBirdPaise = custom.early_bird !== undefined ? Number(custom.early_bird) : defaultEb;
    const regularPaise = custom.regular !== undefined ? Number(custom.regular) : defaultReg;
    const lastWeekPaise = custom.last_week !== undefined ? Number(custom.last_week) : defaultLw;

    const ebRupees = Math.round(earlyBirdPaise / 100);
    const regRupees = Math.round(regularPaise / 100);
    const lwRupees = Math.round(lastWeekPaise / 100);

    const isKidOThon = staticOption.distance === "Kid-o-thon";
    const isEarlyBirdActive = earlyBirdEnabled !== false;
    const currentFee = live?.current_fee_paise != null && Number.isFinite(Number(live.current_fee_paise)) ? Math.round(Number(live.current_fee_paise) / 100) : null;
    const livePriceType = live?.price_type;
    const fee = currentFee !== null
      ? `₹${currentFee} ${livePriceType === "early_bird" ? "early bird" : livePriceType === "last_week" ? "last-week" : isKidOThon ? "fixed" : "standard"}`
      : isKidOThon
      ? `₹${regRupees} fixed`
      : isEarlyBirdActive
        ? `₹${ebRupees} early bird`
        : `₹${regRupees} regular`;
    const pricing = isKidOThon
      ? `₹${regRupees} fixed fee`
      : isEarlyBirdActive
        ? `₹${ebRupees} early bird · ₹${regRupees} regular · ₹${lwRupees} last week`
        : `₹${regRupees} regular · ₹${lwRupees} last week (Early bird ended)`;

    const descriptions = {
      "60 Km Road Challenge": "A 60 km road challenge for riders looking for a longer distance.",
      "30 Km MTB Challenge": "A 30 km mountain-bike challenge.",
      "10 Km Green Ride": "A 10 km community ride for a cleaner, greener city.",
      "Kid-o-thon": "A ride for young cyclists in a closed, monitored area.",
    };
    const description = descriptions[staticOption.distance] || staticOption.description;

    return {
      ...staticOption,
      minAge,
      maxAge,
      capacity,
      available_slots: live?.available_slots != null && Number.isFinite(Number(live.available_slots)) ? Number(live.available_slots) : capacity,
      current_fee_paise: live?.current_fee_paise != null && Number.isFinite(Number(live.current_fee_paise)) ? Number(live.current_fee_paise) : null,
      hasLiveAvailability: Boolean(live && live.available_slots != null && Number.isFinite(Number(live.available_slots)) && live.current_fee_paise != null && Number.isFinite(Number(live.current_fee_paise))),
      isFull: Boolean(live?.is_full),
      registrationOpen: registrationAvailability?.registration_open !== false,
      fee,
      pricing,
      description,
      early_bird: earlyBirdPaise,
      regular: regularPaise,
      last_week: lastWeekPaise,
    };
  });
}

export function rideAgeLabel(ride) {
  if (ride.minAge != null && ride.maxAge != null) return `Ages ${ride.minAge}–${ride.maxAge}`;
  if (ride.minAge != null) return `Ages ${ride.minAge}+`;
  if (ride.maxAge != null) return `Up to age ${ride.maxAge}`;
  return "See eligibility at registration";
}
