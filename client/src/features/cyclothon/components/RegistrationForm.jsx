import { AddressLocationFields } from "../../../components/address/AddressLocationFields";
import { canonicalState } from "../../../components/address/locationOptions";
import { guardianRequiredForAge } from "../participantAge";
import { RegistrationEmailVerification } from "./RegistrationEmailVerification";
import { rideAgeLabel } from "../rideOptions";
import { forwardRef, useState, useRef, useCallback, useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { toast } from "react-toastify";
import Confetti from "react-confetti";
import { useReducedMotion } from "framer-motion";
import { request } from "../../../api/http";
import { openCashfreeCheckout, assertRegistrationConfirmed } from "../../../api/cashfree";
import { LoadingIndicator } from "../../../components/LoadingIndicator";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { EVENT } from "../constants";
import { useSiteSettings, getMergedRideOptions } from "../../../state/SiteSettingsContext";
import { PolicyModal } from "../../../components/PolicyModal";
import { ErrorAlert } from "../../../components/ErrorAlert";
import { normalizeError } from "../../../utils/errorHandler";
import { registrationStepFields, invalidRegistrationStep } from "../registrationSteps";
import { WhatsAppPreferencesSection } from "./WhatsAppPreferencesSection";

const COUNTRY_CODES = [
  { code: "+91", label: "🇮🇳 +91", name: "India" },
  { code: "+1", label: "🇺🇸 +1", name: "USA / Canada" },
  { code: "+44", label: "🇬🇧 +44", name: "United Kingdom" },
  { code: "+971", label: "🇦🇪 +971", name: "UAE" },
  { code: "+65", label: "🇸🇬 +65", name: "Singapore" },
  { code: "+61", label: "🇦🇺 +61", name: "Australia" },
  { code: "+49", label: "🇩🇪 +49", name: "Germany" },
  { code: "+33", label: "🇫🇷 +33", name: "France" },
  { code: "+81", label: "🇯🇵 +81", name: "Japan" },
  { code: "+966", label: "🇸🇦 +966", name: "Saudi Arabia" },
  { code: "+977", label: "🇳🇵 +977", name: "Nepal" },
];

const initialValues = (route) => ({
  full_name: "",
  email: "",
  phone_raw: "",
  age: "",
  guardian_name: "",
  guardian_relationship: "",
  guardian_email: "",
  guardian_phone_raw: "",
  guardian_consent_accepted: false,
  media_consent_accepted: false,
  city: "",
  address_line1: "",
  address_line2: "",
  state: "",
  postal_code: "",
  gender: "",
  ride_category: route,
  organization_type: "Individual",
  organization_name: "",
  t_shirt_size: "M",
  waiver_accepted: false,
  privacy_accepted: false,
  whatsapp_use_primary: true,
  whatsapp_opt_in: false,
  whatsapp_phone_raw: "",
});

const AFFILIATION_OPTIONS = [
  { value: "Individual", label: "Independent", description: "I am registering on my own" },
  { value: "School/College", label: "School / College", description: "Student or institution team" },
  { value: "Corporate", label: "Corporate", description: "Company or workplace team" },
  { value: "Cycling Club", label: "Cycling club", description: "Club or sports group" },
];

export function RegistrationForm({ initialRoute, onCategoryChange }) {
  const {
    register,
    handleSubmit,
    trigger,
    getValues,
    setFocus,
    setValue,
    watch,
    formState: { errors },
  } = useForm({ defaultValues: initialValues(initialRoute) });

  const [step, setStep] = useState(0);
  const [phoneCountryCode, setPhoneCountryCode] = useState("+91");
  const [whatsappCountryCode, setWhatsappCountryCode] = useState("+91");

  const reduceMotion = useReducedMotion();
  const { settings, loading: settingsLoading, refreshSettings } = useSiteSettings();
  const [status, setStatus] = useState({ state: "idle", message: "", error: null });
  const [emailProof, setEmailProof] = useState(null);
  const participantEmail = String(watch("email") || "").trim().toLowerCase();
  useEffect(() => { setEmailProof(null); }, [participantEmail]);
  const hasVerifiedEmail = () => emailProof?.email === participantEmail && emailProof.expiresAt > Date.now();
  const submissionLock = useRef(false);
  const [pendingRegistration, updatePendingRegistration] = useState(null);
  const setPendingRegistration = (value) => {
    updatePendingRegistration(value);
    try {
      if (value) sessionStorage.setItem("nv-pending-checkout", JSON.stringify({ id: value.id, checkout: value.checkout }));
      else sessionStorage.removeItem("nv-pending-checkout");
    } catch { /* Checkout still works if browser storage is unavailable. */ }
  };
  const [policyModal, setPolicyModal] = useState({ isOpen: false, tab: "refund" });
  const selectedRoute = watch("ride_category");
  useEffect(() => { onCategoryChange?.(selectedRoute); }, [selectedRoute, onCategoryChange]);
  const [committedAge, setCommittedAge] = useState(null);
  const rideOptions = useMemo(
    () => getMergedRideOptions(settings?.race_categories, settings?.early_bird_enabled, settings?.registration_availability),
    [settings?.race_categories, settings?.early_bird_enabled, settings?.registration_availability]
  );
  const selectedRide =
    rideOptions.find((route) => route.distance === selectedRoute) || { title: "Choose a category", fee: "Select a ride to see your fee", pricing: "", kit: [], jersey: false };
  const requiresGuardianConsent = guardianRequiredForAge(committedAge, selectedRide);
  async function commitAge() {
    const value = getValues("age");
    const valid = await trigger("age");
    if (Object.is(getValues("age"), value)) setCommittedAge(valid ? value : null);
  }
  const requiresSafetyEquipment = ["60 Km Road Challenge", "30 Km MTB Challenge"].includes(selectedRoute);
  const orgType = watch("organization_type");
  useEffect(() => {
    if (!selectedRide.jersey) setValue("t_shirt_size", "N/A");
    else if (watch("t_shirt_size") === "N/A") setValue("t_shirt_size", "M");
  }, [selectedRide.jersey, setValue, watch]);


  function changeStep(next) {
    setStep(next);
    window.setTimeout(() => document.getElementById("registration-heading")?.focus(), 0);
  }

  async function nextStep() {
    let guardianRequired = requiresGuardianConsent;
    if (step === 1) {
      const validAge = await trigger("age", { shouldFocus: true });
      const age = getValues("age");
      setCommittedAge(validAge ? age : null);
      if (!validAge) return;
      guardianRequired = guardianRequiredForAge(age, selectedRide);
      if (guardianRequired && !requiresGuardianConsent) {
        toast.info("Please complete the parent or guardian details below.");
        window.setTimeout(() => setFocus("guardian_name"), 0);
        return;
      }
    }
    const fields = registrationStepFields({
      step, guardianRequired, organizationType: orgType,
      whatsappOptIn: watch("whatsapp_opt_in"), whatsappUsePrimary: watch("whatsapp_use_primary"),
    });
    if (await trigger(fields, { shouldFocus: true })) {
      if (step === 1 && !hasVerifiedEmail()) {
        toast.error("Verify your email address before continuing.");
        document.getElementById("registration-email-code")?.focus();
        return;
      }
      changeStep(Math.min(step + 1, 2));
    }
  }

  function showInvalidStep(invalid) {
    const { field, step: invalidStep } = invalidRegistrationStep(invalid);
    changeStep(invalidStep);
    window.setTimeout(() => setFocus(field), 0);
  }


  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paymentMode = params.get("payment");
    const returnOrderId = params.get("order_id");

    if (paymentMode !== "return") {
      try {
        const saved = JSON.parse(sessionStorage.getItem("nv-pending-checkout") || "null");
        if (saved?.checkout && Number.isSafeInteger(saved.id)) {
          updatePendingRegistration(saved);
          setStatus({ state: "error", message: "Your previous checkout is awaiting verification. Retry it below before starting another registration.", error: null });
          setStep(2);
        }
      } catch { /* Ignore unavailable or invalid browser storage. */ }
    }
    if (paymentMode === "return" && returnOrderId) {
      setStatus({ state: "loading", message: "Verifying your payment with Cashfree…", error: null });
      request("/cyclothon/registrations/verify-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_id: returnOrderId }),
      })
        .then(assertRegistrationConfirmed)
        .then((completedRegistration) => {
          setPendingRegistration(null);
          setStatus({
            state: "success",
            message: `You are registered! Your rider ID is #${completedRegistration.id}.`,
            error: null,
          });
          toast.success("Payment verified and registration confirmed!");
          const cleanUrl = window.location.pathname;
          window.history.replaceState({}, document.title, cleanUrl);
        })
        .catch((err) => {
          const normalized = normalizeError(err);
          setStatus({
            state: "error",
            error: normalized,
            message: normalized.message,
          });
          toast.error(normalized.message);
        });
    }
  }, []);

  const submit = async (form) => {
    if (submissionLock.current || status.state === "loading" || pendingRegistration?.checkout) return;
    if (!selectedRide.hasLiveAvailability || selectedRide.isFull || selectedRide.registrationOpen === false || settings.registration_open === false) {
      setStatus({ state: "error", message: "Please check current availability before continuing to payment.", error: null });
      void refreshSettings();
      return;
    }
    if (!hasVerifiedEmail()) {
      setEmailProof(null); changeStep(1);
      toast.error("Verify your email address before continuing to payment.");
      return;
    }
    let createdPendingRegistration = null;
    const ageNum = Number(form.age);
    const cleanPhone = String(form.phone_raw || "").trim().replace(/\D+/g, "");
    const fullPhone = `${phoneCountryCode}${cleanPhone}`;
    const guardianPhoneDigits = String(form.guardian_phone_raw || "").trim().replace(/\D+/g, "");

    const usePrimaryWhatsapp = Boolean(form.whatsapp_use_primary);
    const cleanWhatsappPhone = String(form.whatsapp_phone_raw || "").trim().replace(/\D+/g, "");
    const fullWhatsappPhone = (!usePrimaryWhatsapp && cleanWhatsappPhone)
      ? `${whatsappCountryCode}${cleanWhatsappPhone}`
      : null;

    const expectedFeePaise = selectedRide?.current_fee_paise ?? undefined;

    const payload = {
      full_name: form.full_name,
      email: form.email,
      email_verification_token: emailProof.token,
      phone: fullPhone,
      // The API retains this as a safe fallback for existing event operations.
      // A separate emergency number is intentionally no longer required at signup.
      emergency_contact: fullPhone,
      age: ageNum,
      guardian_name: requiresGuardianConsent ? form.guardian_name : null,
      guardian_relationship: requiresGuardianConsent ? form.guardian_relationship : null,
      guardian_email: requiresGuardianConsent ? form.guardian_email : null,
      guardian_phone: requiresGuardianConsent ? `+91${guardianPhoneDigits}` : null,
      // The participant supplies guardian contact details; this does not record guardian consent.
      guardian_consent_accepted: false,
      media_consent_accepted: Boolean(form.media_consent_accepted),
      city: form.city,
      address_line1: form.address_line1,
      address_line2: form.address_line2?.trim() || null,
      state: form.state,
      postal_code: form.postal_code,
      gender: form.gender,
      ride_category: form.ride_category,
      organization_type: form.organization_type || "Individual",
      organization_name:
        form.organization_type === "Individual" ? null : form.organization_name?.trim() || null,
      t_shirt_size: form.t_shirt_size || "N/A",
      waiver_accepted: Boolean(form.waiver_accepted),
      privacy_accepted: Boolean(form.privacy_accepted),
      whatsapp_use_primary: usePrimaryWhatsapp,
      whatsapp_number: fullWhatsappPhone,
      whatsapp_opt_in: Boolean(form.whatsapp_opt_in),
      expected_fee_paise: expectedFeePaise,
    };

    submissionLock.current = true;
    setStatus({ state: "loading", message: "Securing your place…" });
    try {
      const registration = await request("/cyclothon/registrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (registration.checkout) {
        createdPendingRegistration = { id: registration.id, checkout: registration.checkout };
        setPendingRegistration(createdPendingRegistration);
        const completedRegistration = await openCashfreeCheckout({
          checkout: registration.checkout,
          verifyPayment: () =>
            request(`/cyclothon/registrations/${registration.id}/payment/verify`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ order_id: registration.checkout.order_id }),
            }),
        });
        setPendingRegistration(null);
        setStatus({
          state: "success",
          message: `You are registered. Your rider ID is #${completedRegistration.id}.`,
        });
      } else {
        assertRegistrationConfirmed(registration);
        setPendingRegistration(null);
        setStatus({
          state: "success",
          message: `You are registered. Your rider ID is #${registration.id}.`,
        });
      }
      toast.success("Registration confirmed — see you on the road!");
    } catch (error) {
      const normalized = normalizeError(error);
      if (error?.code === "EMAIL_VERIFICATION_REQUIRED") { setEmailProof(null); changeStep(1); }
      if (
        error?.status === 409 ||
        error?.code === "PRICE_CHANGED" ||
        String(error?.message || "").includes("Pricing configuration has changed")
      ) {
        if (typeof refreshSettings === "function") {
          refreshSettings();
        }
      }
      if (createdPendingRegistration?.checkout) {
        setStatus({
          state: "error",
          error: normalized,
          message: "Payment verification is incomplete. Retry the existing checkout below or contact support before making another payment.",
        });
      } else {
        setStatus({
          state: "error",
          error: normalized,
          message: normalized.message,
        });
      }
      toast.error(normalized.message);
    } finally {
      submissionLock.current = false;
    }
  };

  if (status.state === "success")
    return (
      <>
        {!reduceMotion && (
          <Confetti
            aria-hidden="true"
            recycle={false}
            numberOfPieces={220}
            colors={["#d9ff38", "#ff5f3d", "#071313"]}
          />
        )}
        <Success message={status.message} />
      </>
    );

  if (settingsLoading) {
    return <div role="status" className="py-8"><h2 id="registration-heading" className="text-2xl font-bold">Loading registration</h2><p className="mt-3 text-sm">Checking event settings and available categories…</p></div>;
  }
  if (!settings.registration_open && !pendingRegistration?.checkout && status.state !== "loading") {
    return <div className="py-8"><h2 id="registration-heading" className="text-2xl font-bold">Registration is currently closed</h2><p className="mt-4 leading-7">Check event updates for the next registration announcement, or contact nvcyclothon@gmail.com for help.</p>{settings.registration_tentative_date && settings.registration_tentative_date !== "Upcoming Monday at 10:00 AM" && <p className="mt-3 text-sm">Tentative opening: {settings.registration_tentative_date}</p>}<a href="/#routes" className="mt-5 inline-block rounded py-3 font-semibold underline">Explore the categories →</a></div>;
  }

  return (
    <form noValidate onSubmit={(event) => { event.preventDefault(); if (step < 2) { void nextStep(); } else { void handleSubmit(submit, showInvalidStep)(event); } }} className="mx-auto max-w-3xl">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs font-black tracking-[.16em] text-[#ff5f3d] uppercase">
            {EVENT.name} 2026
          </p>
          <h2
            id="registration-heading"
            tabIndex={-1}
            className="mt-1.5 text-3xl font-black tracking-[-.07em] uppercase sm:mt-2 sm:text-4xl"
          >
            Registration
          </h2>
        </div>
        <span className="mb-0.5 shrink-0 rounded-full border border-[#071313]/15 bg-white/60 px-2.5 py-1 text-[10px] font-black tracking-wider">{step + 1} / 3</span>
      </div>

      {step !== 2 && status.state === "error" && <ErrorAlert error={status.error || { code: "ERR_REGISTRATION_FAILED", title: "Please try again", message: status.message }} onDismiss={() => setStatus({ state: "idle", message: "", error: null })} />}
      {step !== 2 && status.state === "loading" && <p role="status" className="mt-4 text-sm">{status.message}</p>}
      <ol aria-label="Registration progress" className="mt-6 grid grid-cols-3 gap-2 text-xs sm:text-sm">
        {["Choose ride", "Your details", "Review & pay"].map((label, index) => <li key={label} aria-current={step === index ? "step" : undefined} className={`rounded-lg border px-2 py-3 ${step === index ? "border-[#071313] bg-[#d9ff38] font-bold" : "border-[#071313]/20"}`}>{index + 1}. {label}</li>)}
      </ol>
      <div hidden={step !== 0}>
      {/* Race Category Selection */}
      <fieldset
        id="ride-category"
        className="mt-7 sm:mt-8"
        aria-invalid={Boolean(errors.ride_category)}
        aria-describedby={errors.ride_category ? "ride-category-error" : undefined}
      >
        <legend className="mb-3 text-xs font-black tracking-[.15em] uppercase">
          Choose your race category
        </legend>
        <div className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2 lg:grid-cols-3">
          {rideOptions.map((route) => {
            const isSelected = selectedRoute === route.distance;
            const ageRequirement = rideAgeLabel(route);
            return (
              <label
                key={route.distance}
                className={`min-h-[7.5rem] rounded-xl border-2 p-3.5 text-center transition sm:min-h-0 ${route.isFull || settings?.registration_open === false ? "cursor-not-allowed border-slate-300 bg-slate-100 opacity-60" : "cursor-pointer"} ${
                  errors.ride_category
                    ? "border-red-600"
                    : isSelected
                      ? "border-[#071313] bg-[#d9ff38] shadow-[3px_3px_0_#071313]"
                      : "border-[#071313]/15 hover:border-[#071313]/40 bg-white/40"
                }`}
              >
                <input
                  className="sr-only"
                  type="radio"
                  name="ride_category"
                  value={route.distance}
                  disabled={route.isFull || settings?.registration_open === false}
                  {...register("ride_category", { required: "Choose a bicycle route" })}
                />
                <b className="block text-sm font-black">{route.title}</b>
                <span className="mt-0.5 block text-xs font-bold text-[#071313]/85">{route.length} · {route.fee}</span>
                <span className="block text-[10px] text-[#071313]/60">{route.hasLiveAvailability ? (route.isFull || settings?.registration_open === false ? "Registration unavailable" : `${route.available_slots} places available`) : "Availability checked before payment"}</span>
                {ageRequirement && (
                  <span className="mt-1 inline-block rounded bg-[#ff5f3d]/20 px-1.5 py-0.5 text-[9px] font-black uppercase text-[#9f3126]">
                    {ageRequirement}
                  </span>
                )}
              </label>
            );
          })}
        </div>
        {errors.ride_category && (
          <FieldError id="ride-category-error" message={errors.ride_category.message} />
        )}
        {(selectedRide?.isFull || selectedRide.registrationOpen === false || settings?.registration_open === false) && (
          <p role="status" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
            {settings?.registration_open === false ? "Registration is currently closed." : `${selectedRide.title} has no places available right now.`}
          </p>
        )}
      </fieldset>

      <div className="mt-5 flex flex-col gap-3 rounded-xl border border-[#071313]/15 bg-white/60 p-3.5 text-sm shadow-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-4">
        <div>
          <b className="block">
            {selectedRide.title}: {selectedRide.fee}
          </b>
          <span className="block text-xs text-[#071313]/65">
            {selectedRide.pricing}. Final fee is confirmed at secure checkout.
          </span>
        </div>
        <span className="self-start rounded-full bg-[#071313] px-3 py-1 text-[10px] font-black tracking-wider text-[#d9ff38] uppercase sm:self-auto">
          Secured by Cashfree Payments
        </span>
      </div>

      </div>
      <div hidden={step !== 1}>
      {/* Rider Personal Information */}
      <div className="mt-6 grid gap-x-4 gap-y-5 sm:mt-8 sm:grid-cols-2">
        <div className="col-span-full border-b border-[#071313]/10 pb-2">
          <h3 className="text-sm font-black uppercase tracking-wider">Rider details</h3>
          <p className="mt-1 text-xs text-[#071313]/60">Contact and participant information for your event entry.</p>
        </div>
        <Field
          label="Full name"
          name="full_name"
          {...register("full_name", {
            required: "Enter your full name",
            minLength: { value: 2, message: "Name must be at least 2 characters" },
          })}
          error={errors.full_name}
          minLength="2"
          maxLength="160"
          autoComplete="name"
          placeholder="e.g. Rajesh Kumar"
        />

        <Field
          label="Email address"
          type="email"
          name="email"
          {...register("email", {
            required: "Enter your email",
            pattern: {
              value: /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
              message: "Enter a valid email address (e.g. name@domain.com)",
            },
            validate: {
              noDisposable: (v) => {
                const domain = v.split("@")[1]?.toLowerCase();
                const blocked = [
                  "tempmail.com", "throwaway.email", "guerrillamail.com",
                  "mailinator.com", "yopmail.com", "trashmail.com",
                  "10minutemail.com", "fakeinbox.com", "sharklasers.com",
                  "guerrillamailblock.com", "grr.la", "dispostable.com",
                  "temp-mail.org", "tempail.com", "mohmal.com",
                ];
                return !blocked.includes(domain) || "Please use a permanent email address";
              },
            },
          })}
          error={errors.email}
          maxLength="255"
          autoComplete="email"
          placeholder="rajesh@example.com"
        />

        <RegistrationEmailVerification email={participantEmail} proof={emailProof} onVerified={setEmailProof} />

        <PhoneField
          id="field-phone_raw"
          label="Phone number"
          countryCode={phoneCountryCode}
          onCountryCodeChange={setPhoneCountryCode}
          {...register("phone_raw", {
            required: "Enter your phone number",
            validate: (value) => {
              const clean = String(value).trim().replace(/\D+/g, "");
              if (phoneCountryCode === "+91") {
                if (!/^[6-9]\d{9}$/.test(clean))
                  return "Enter a valid 10-digit Indian mobile number starting with 6-9";
              } else {
                if (clean.length < 7 || clean.length > 14)
                  return "Enter a valid phone number (7–14 digits)";
              }
              return true;
            },
          })}
          error={errors.phone_raw}
          inputMode="tel"
          autoComplete="tel-national"
          placeholder={phoneCountryCode === "+91" ? "98765 43210" : "Phone number"}
        />

        <Field
          label="Age"
          type="number"
          min={selectedRide.minAge ?? 5}
          max={selectedRide.maxAge ?? 100}
          step="1"
          name="age"
          {...register("age", {
            required: "Enter your age",
            valueAsNumber: true,
            onBlur: commitAge,
            min: {
              value: selectedRide?.minAge ? Math.min(selectedRide.minAge, 10) : 5,
              message: "Enter a valid participant age",
            },
            max: { value: 100, message: "Enter an age of 100 or below" },
            validate: (value) => {
              if (!Number.isInteger(value)) return "Enter your age in whole years";
              if (selectedRide?.minAge && value < selectedRide.minAge) {
                return `${selectedRide.title} is open to riders aged ${selectedRide.minAge} and above`;
              }
              if (selectedRide?.maxAge && value > selectedRide.maxAge) {
                return `${selectedRide.title} is for riders aged ${selectedRide.minAge || 10}–${selectedRide.maxAge}`;
              }
              return true;
            },
          })}
          error={errors.age}
          autoComplete="off"
          placeholder="e.g. 28"
        />

        {requiresGuardianConsent && (
          <fieldset className="col-span-full rounded-2xl border-2 border-sky-300 bg-sky-50 p-4 text-[#071313] sm:p-5">
            <legend className="px-2 text-sm font-black">Parent or lawful guardian details</legend>
            <p className="mb-4 text-xs leading-5 text-[#071313]/75">
              Enter a parent or lawful guardian’s contact details so the event team can manage the participant’s entry and safety. Entering these details does not confirm guardian consent. A parent or lawful guardian must accompany participants under 18 and confirm consent at check-in.
            </p>
            <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
              <Field label="Parent / guardian full name" {...register("guardian_name", { shouldUnregister: true, required: "Enter the parent or guardian’s full name", minLength: { value: 2, message: "Enter a valid name" } })} error={errors.guardian_name} maxLength="160" autoComplete="name" />
              <Field label="Relationship to participant" {...register("guardian_relationship", { shouldUnregister: true, required: "Enter the relationship to the participant", minLength: { value: 2, message: "Enter the relationship" } })} error={errors.guardian_relationship} maxLength="80" placeholder="e.g. Mother, father, lawful guardian" />
              <Field label="Parent / guardian email" type="email" {...register("guardian_email", { shouldUnregister: true, required: "Enter the parent or guardian’s email", pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: "Enter a valid email address" } })} error={errors.guardian_email} maxLength="255" autoComplete="email" />
              <Field label="Parent / guardian mobile (+91)" type="tel" {...register("guardian_phone_raw", { shouldUnregister: true, required: "Enter the parent or guardian’s mobile number", validate: (value) => /^[6-9]\d{9}$/.test(String(value).replace(/\D+/g, "")) || "Enter a valid 10-digit Indian mobile number" })} error={errors.guardian_phone_raw} maxLength="16" inputMode="tel" autoComplete="tel-national" placeholder="98765 43210" />
            </div>
          </fieldset>
        )}

        <fieldset className="col-span-full rounded-xl border border-[#071313]/15 p-4">
          <legend className="px-1 text-sm font-semibold">Postal address</legend>
          <p className="mt-2 text-xs leading-5 text-[#071313]/65">Enter your complete address for event correspondence and participant records.</p>
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <Field
          label="Address line 1"
          {...register("address_line1", {
            required: "Enter your house / building and street address",
            minLength: { value: 3, message: "Enter at least 3 characters" },
          })}
          error={errors.address_line1}
          maxLength="200"
          autoComplete="address-line1"
          placeholder="House / flat, building, street"
        />

        <Field
          label="Address line 2 (optional)"
          {...register("address_line2")}
          error={errors.address_line2}
          maxLength="200"
          autoComplete="address-line2"
          placeholder="Area, landmark"
        />

        <AddressLocationFields
          city={watch("city")} state={watch("state")}
          onCityChange={value=>setValue("city",value,{shouldDirty:true})}
          onStateChange={value=>setValue("state",value,{shouldDirty:true,shouldValidate:true})}
          cityInputProps={register("city",{required:"Enter your city",minLength:{value:2,message:"Enter at least 2 characters"}})}
          stateInputProps={register("state",{required:"Choose your state or union territory",validate:value=>Boolean(canonicalState(value)) || "Choose a state or union territory from the suggestions"})}
          cityError={errors.city} stateError={errors.state}
        />

        <Field
          label="6-digit PIN code"
          {...register("postal_code", {
            required: "Enter your 6-digit PIN code",
            maxLength: { value: 6, message: "Enter a valid 6-digit PIN code" },
            pattern: { value: /^\d{6}$/, message: "Enter a valid 6-digit PIN code" },
          })}
          error={errors.postal_code}
          maxLength="6"
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="e.g. 486001"
        />

          </div>
        </fieldset>

        <label className="text-xs font-black tracking-[.1em] uppercase">
          Gender
          <select
            {...register("gender", { required: "Choose a gender category" })}
            aria-invalid={Boolean(errors.gender)}
            className={`mt-2 w-full border-b-2 bg-transparent py-3 text-base font-medium normal-case outline-none transition focus:border-[#ff5f3d] ${errors.gender ? "border-red-600" : "border-[#071313]/25"}`}
          >
            <option value="" disabled>
              Select gender
            </option>
            <option>Female</option>
            <option>Male</option>
            <option>Non-binary</option>
            <option>Prefer not to say</option>
          </select>
          {errors.gender && <FieldError id="field-gender-error" message={errors.gender.message} />}
        </label>

      </div>

      {/* WhatsApp Updates and Preferences */}
      <WhatsAppPreferencesSection
        register={register}
        watch={watch}
        errors={errors}
        whatsappCountryCode={whatsappCountryCode}
        setWhatsappCountryCode={setWhatsappCountryCode}
        primaryPhone={watch("phone_raw") ? `${phoneCountryCode} ${watch("phone_raw")}` : ""}
      />

      {/* Organization / Affiliation Section */}
      <fieldset className="mt-7 rounded-2xl border border-[#071313]/15 bg-white/55 p-3.5 shadow-sm sm:mt-8 sm:p-5">
        <legend className="sr-only">Affiliation and representation</legend>
        <p className="text-xs font-black tracking-[.15em] text-[#ff5f3d] uppercase">
          Ride together, if you want
        </p>
        <h3 className="mt-1 text-base font-black tracking-tight sm:text-lg">
          Are you representing a group?
        </h3>
        <p className="mt-1 text-xs leading-5 text-[#071313]/70">
          This is optional. Pick Independent if you are not riding for a school, company, or club.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {AFFILIATION_OPTIONS.map((option) => {
            const selected = orgType === option.value;
            return (
              <label
                key={option.value}
                className={`min-h-[6.5rem] cursor-pointer rounded-xl border p-2.5 text-left transition focus-within:ring-2 focus-within:ring-[#ff5f3d] sm:min-h-0 sm:p-3 ${
                  selected
                    ? "border-[#071313] bg-[#d9ff38] shadow-[2px_2px_0_#071313]"
                    : "border-[#071313]/15 bg-white hover:border-[#071313]/45"
                }`}
              >
                <input className="sr-only" type="radio" value={option.value} {...register("organization_type")} />
                <span className="block text-xs font-black leading-4">{option.label}</span>
                <span className="mt-1 block text-[10px] leading-4 text-[#071313]/65">{option.description}</span>
              </label>
            );
          })}
        </div>

        {orgType !== "Individual" && (
          <Field
            label="Organization / Institute name"
            name="organization_name"
            wrapperClassName="mt-4"
            placeholder={
              orgType === "School/College"
                ? "e.g. Rewa Engineering College / Model Science College"
                : orgType === "Corporate"
                  ? "e.g. Tata Consultancy Services / UltraTech"
                  : orgType === "Cycling Club"
                    ? "e.g. Vindhya Riders Club / Rewa Pedalers"
                    : "Optional: Team or club name"
            }
            {...register("organization_name", { shouldUnregister: true,
              required:
                orgType && orgType !== "Individual"
                  ? "Enter your organization or institute name"
                  : false,
              maxLength: { value: 200, message: "Maximum 200 characters" },
            })}
            error={errors.organization_name}
            maxLength="200"
            autoComplete="organization"
          />
        )}
      </fieldset>

      </div>
      <div hidden={step !== 2}>
      <div className="mt-6 rounded-xl border border-[#071313]/20 bg-white p-5">
        <h3 className="text-xl font-bold">Check your entry</h3>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-[#071313]/65">Rider</dt><dd className="mt-1 font-semibold">{watch("full_name")}, age {watch("age")}</dd></div>
          <div><dt className="text-[#071313]/65">Category</dt><dd className="mt-1 font-semibold">{selectedRide.title} · {selectedRide.length}</dd></div>
          <div><dt className="text-[#071313]/65">Email</dt><dd className="mt-1 break-all font-semibold">{watch("email")}</dd></div>
          <div><dt className="text-[#071313]/65">Mobile</dt><dd className="mt-1 font-semibold">{phoneCountryCode} {watch("phone_raw")}</dd></div>
          <div className="sm:col-span-2"><dt className="text-[#071313]/65">Postal address</dt><dd className="mt-1 break-words font-semibold">{[watch("address_line1"),watch("address_line2"),watch("city"),watch("state"),watch("postal_code")].filter(Boolean).join(", ")}</dd></div>
          <div><dt className="text-[#071313]/65">Entry fee</dt><dd className="mt-1 font-semibold">{selectedRide.fee}</dd></div>
        </dl>
        <p className="mt-4 text-sm leading-6">Your entry is confirmed after successful payment verification.</p>
      </div>
      {!selectedRide.hasLiveAvailability && <div role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm"><p>We need to check the current fee and places before opening payment.</p><button type="button" onClick={() => refreshSettings()} className="mt-2 rounded py-2 font-bold underline">Check availability again</button></div>}
      {requiresSafetyEquipment && (
        <aside
          className="mt-4 rounded-2xl border-2 border-[#ff5f3d]/55 bg-[#ff5f3d]/10 p-4 shadow-sm sm:p-5"
          aria-label="Mandatory safety equipment notice"
        >
          <p className="text-xs font-black tracking-[.12em] text-[#9f3126] uppercase">
            ⚠ Mandatory safety equipment
          </p>
          <p className="mt-2 text-sm font-bold leading-5 text-[#071313]">
            {selectedRide.title} riders must arrive with a certified cycling helmet and all event-required safety equipment. Riders without the required equipment will not be permitted to start.
          </p>
          <p className="mt-2 text-xs leading-5 text-[#071313]/75">
            Please review the rider waiver and safety rules before continuing. The event team’s safety decision is final.
          </p>
        </aside>
      )}

      {selectedRoute === "Kid-o-thon" && (
        <aside
          className="mt-4 rounded-2xl border border-sky-300 bg-sky-50 p-4 text-[#071313] shadow-sm sm:p-5"
          aria-label="Kid-o-thon supervision notice"
        >
          <p className="text-xs font-black tracking-[.12em] text-sky-800 uppercase">
            Kid-o-thon: closed and monitored area
          </p>
          <p className="mt-2 text-sm font-bold leading-5">
            Kid-o-thon is for riders aged {selectedRide?.minAge || 10}–{selectedRide?.maxAge || 13} and takes place in a closed, monitored riding area. A parent or legal guardian must accompany each child.
          </p>
        </aside>
      )}

      {selectedRide.jersey ? (
        <div className="mt-5 flex flex-wrap items-center gap-2.5 sm:mt-6 sm:gap-3">
          <label htmlFor="t-shirt" className="text-sm font-bold">
            Challenge jersey size
          </label>
          <select
            id="t-shirt"
            name="t_shirt_size"
            {...register("t_shirt_size")}
            className="min-h-11 border-b-2 border-[#071313] bg-transparent px-2 py-2 font-bold"
          >
            {["XS", "S", "M", "L", "XL", "XXL"].map((size) => (
              <option key={size}>{size}</option>
            ))}
          </select>
        </div>
      ) : (
        <input type="hidden" value="N/A" {...register("t_shirt_size")} />
      )}

      <ConsentCheckbox
        name="waiver_accepted"
        {...register("waiver_accepted", { required: "Accept the rider waiver to continue" })}
        error={errors.waiver_accepted}
      >
        I understand bicycle riding carries inherent risk and agree to the{" "}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            setPolicyModal({ isOpen: true, tab: "waiver" });
          }}
          className="font-bold underline text-[#ff5f3d] hover:text-[#d9492c]"
        >
          NV Cyclothon rider waiver
        </button>{" "}
        and safety rules (helmets compulsory).
      </ConsentCheckbox>

      {/* Cancellation and refund summary */}
      <div className="rounded-2xl border border-[#ff5f3d]/30 bg-[#ff5f3d]/10 p-3.5 text-xs text-[#071313] shadow-sm dark:text-white/90 sm:p-4">
        <p className="font-bold uppercase tracking-wider text-[#ff5f3d] text-[11px]">
          Cancellation and refunds
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-black/75 dark:text-white/75">
          Voluntary cancellations and no-shows are not ordinarily refundable. If the organiser cancels or postpones the event, the available refund or transfer options are described in the policy. Read our{" "}
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              setPolicyModal({ isOpen: true, tab: "refund" });
            }}
            className="font-bold underline text-[#ff5f3d] hover:text-[#d9492c]"
          >
            Cancellation & Refund Policy
          </button>{" "}
          and{" "}
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              setPolicyModal({ isOpen: true, tab: "terms" });
            }}
            className="font-bold underline text-[#ff5f3d] hover:text-[#d9492c]"
          >
            Terms & Conditions
          </button>.
        </p>
      </div>

      <aside className="mt-5 rounded-xl border border-[#071313]/15 bg-white/70 p-3.5 text-xs leading-5 text-[#071313]/75">
        <strong className="text-[#071313]">Privacy summary · nvc-2026-2.</strong> RDCA uses the details in this form to manage your entry, eligibility, payment, check-in, event messages, and safety response. Cashfree handles payment; service providers operate email, hosting, and the database. Postal address is required for participant records and event correspondence; promotional photo permission is optional. WhatsApp updates are off unless you opt in. For data requests or privacy concerns, contact nvcyclothon@gmail.com or +91 88395 03099. Read the full privacy notice below.
      </aside>

      <ConsentCheckbox
        name="privacy_accepted"
        {...register("privacy_accepted", { required: "Accept the privacy notice to continue" })}
        error={errors.privacy_accepted}
      >
        I acknowledge that I have read the{" "}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            setPolicyModal({ isOpen: true, tab: "privacy" });
          }}
          className="font-bold underline text-[#ff5f3d] hover:text-[#d9492c]"
        >
          privacy notice
        </button>. This notice explains how event registration information is handled. WhatsApp updates are a separate optional choice.
      </ConsentCheckbox>

      <ConsentCheckbox
        name="media_consent_accepted"
        {...register("media_consent_accepted")}
      >
        I separately agree that event photographs or video identifying me (or, if I am the parent / lawful guardian, the minor participant) may be used in NV Cyclothon event reports and promotional materials. This is optional and does not affect registration.
      </ConsentCheckbox>

      <Button
        type="submit"
        size="lg"
        disabled={status.state === "loading" || Boolean(pendingRegistration?.checkout) || !selectedRoute || !selectedRide.hasLiveAvailability || selectedRide?.isFull || selectedRide.registrationOpen === false || settings?.registration_open === false}
        className="mt-6 w-full disabled:cursor-wait sm:mt-7"
      >
        {status.state === "loading" ? (
          <LoadingIndicator label="OPENING PAYMENT…" className="text-white" inline />
        ) : (
          "Continue to payment →"
        )}
      </Button>

      {/* Sanitized User-Friendly Error Alert with Standard Error Code */}
      {status.state === "error" && (
        <ErrorAlert
          error={
            status.error || {
              code: "ERR_REGISTRATION_FAILED",
              title: "Registration Unsuccessful",
              message: status.message,
            }
          }
          onRetry={pendingRegistration?.checkout ? undefined : () => { if (new URLSearchParams(window.location.search).get("payment") === "return") window.location.reload(); else handleSubmit(submit, showInvalidStep)(); }}
          onDismiss={() => setStatus({ state: "idle", message: "", error: null })}
        />
      )}

      {status.state === "error" && pendingRegistration?.checkout && (
        <Button
          type="button"
          size="lg"
          className="mt-3 w-full border-2 border-[#ff5f3d] bg-transparent text-[#ff5f3d] hover:bg-[#ff5f3d] hover:text-white"
          onClick={async () => {
            setStatus({ state: "loading", message: "Reopening payment…", error: null });
            try {
              const completedRegistration = await openCashfreeCheckout({
                checkout: pendingRegistration.checkout,
                verifyPayment: () =>
                  request(`/cyclothon/registrations/${pendingRegistration.id}/payment/verify`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ order_id: pendingRegistration.checkout.order_id }),
                  }),
              });
              setPendingRegistration(null);
              setStatus({
                state: "success",
                message: `You are registered. Your rider ID is #${completedRegistration.id}.`,
                error: null,
              });
              toast.success("Registration confirmed — see you on the road!");
            } catch (error) {
              const normalized = normalizeError(error);
              setStatus({
                state: "error",
                error: normalized,
                message: "Payment verification is incomplete. Retry the existing checkout below or contact support before making another payment.",
              });
              toast.error(normalized.message);
            }
          }}
        >
          RETRY PAYMENT →
        </Button>
      )}

      {status.state === "loading" && (
        <p aria-live="polite" className="mt-4 text-center text-xs text-[#071313]/65">
          {status.message}
        </p>
      )}
      <ErrorSummary errors={errors} />

      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#071313]/15 pt-5">
        {step > 0 ? <button type="button" disabled={status.state === "loading" || Boolean(pendingRegistration)} onClick={() => changeStep(step - 1)} className="min-h-12 rounded-full border border-[#071313]/30 px-5 py-3 font-semibold disabled:opacity-50">← {step === 2 ? "Edit details" : "Choose another ride"}</button> : <a href="/#routes" className="rounded py-3 text-sm font-semibold underline underline-offset-4">Compare all categories</a>}
        {step < 2 && <Button type="button" onClick={nextStep} disabled={status.state === "loading" || settings.registration_open === false || selectedRide.registrationOpen === false || selectedRide.isFull}>{step === 0 ? "Continue to your details →" : "Review your entry →"}</Button>}
      </div>
      <PolicyModal
        isOpen={policyModal.isOpen}
        onClose={() => setPolicyModal({ isOpen: false, tab: "refund" })}
        initialTab={policyModal.tab}
      />
    </form>
  );
}

const PhoneField = forwardRef(function PhoneField(
  { label, countryCode, onCountryCodeChange, error, id, ...props },
  ref
) {
  return (
    <label htmlFor={id} className="text-xs font-black tracking-[.1em] uppercase">
      {label}
      <div
        className={`mt-2 flex items-center border-b-2 bg-transparent transition focus-within:border-[#ff5f3d] ${
          error ? "border-red-600" : "border-[#071313]/25"
        }`}
      >
        <select
          value={countryCode}
          onChange={(e) => onCountryCodeChange(e.target.value)}
          aria-label="Country calling code"
          className="w-[4.75rem] shrink-0 cursor-pointer truncate bg-transparent py-3 pr-1 text-sm font-bold text-[#071313] outline-none sm:w-24"
        >
          {COUNTRY_CODES.map((c) => (
            <option key={c.code} value={c.code} className="bg-white py-1 text-[#071313]">
              {c.label} ({c.name})
            </option>
          ))}
        </select>
        <span className="mr-2 text-[#071313]/30">|</span>
        <input
          id={id}
          ref={ref}
          {...props}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className="w-full bg-transparent py-3 text-base font-medium normal-case outline-none"
        />
      </div>
      {error && <FieldError id={`${id}-error`} message={error.message} />}
    </label>
  );
});

const Field = forwardRef(function Field({ label, error, wrapperClassName = "", ...props }, ref) {
  const id = `field-${props.name}`;
  return (
    <label htmlFor={id} className={`block text-xs font-black tracking-[.1em] uppercase ${wrapperClassName}`}>
      {label}
      <Input
        id={id}
        ref={ref}
        {...props}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className={error ? "border-red-600" : undefined}
      />
      {error && <FieldError id={`${id}-error`} message={error.message} />}
    </label>
  );
});

const ConsentCheckbox = forwardRef(function ConsentCheckbox(
  { name, error, children, ...props },
  ref
) {
  const id = `field-${name}`;
  return (
    <div className="mt-4">
      <label className="flex items-start gap-3 text-[13px] leading-5 sm:text-sm" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          name={name}
          ref={ref}
          {...props}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`mt-0.5 h-5 w-5 shrink-0 accent-[#ff5f3d] ${
            error ? "outline outline-2 outline-red-600" : ""
          }`}
        />
        <span className="min-w-0 flex-1">
          {children}
        </span>
      </label>
      {error && <FieldError id={`${id}-error`} message={error.message} />}
    </div>
  );
});

function FieldError({ id, message }) {
  return (
    <span id={id} role="alert" className="mt-1 block text-xs font-medium normal-case tracking-normal text-red-700">
      {message}
    </span>
  );
}

function ErrorSummary({ errors }) {
  const fields = Object.entries(errors);
  if (!fields.length) return null;
  const labels = {
    full_name: "Full name",
    email: "Email address",
    phone_raw: "Phone number",
    age: "Age",
    city: "City",
    address_line1: "Address line 1",
    address_line2: "Address line 2",
    state: "State / union territory",
    postal_code: "Postal / PIN code",
    gender: "Gender",
    ride_category: "Bicycle route",
    organization_name: "Organization / Institute name",
    waiver_accepted: "Rider waiver",
    privacy_accepted: "Privacy notice",
  };
  const targets = {
    ride_category: "ride-category",
    phone_raw: "field-phone_raw",
    waiver_accepted: "field-waiver_accepted",
    privacy_accepted: "field-privacy_accepted",
  };
  return (
    <section
      role="alert"
      aria-labelledby="form-error-summary"
      className="mt-4 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900"
    >
      <h3 id="form-error-summary" className="font-bold">
        Please correct the following:
      </h3>
      <ul className="mt-2 list-disc pl-5">
        {fields.map(([name, error]) => (
          <li key={name}>
            <a className="underline" href={`#${targets[name] || `field-${name}`}`}>
              {labels[name] || name}: {error.message}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Success({ message }) {
  return (
    <div className="grid min-h-[480px] place-items-center text-center">
      <div>
        <span className="inline-grid h-16 w-16 place-items-center rounded-full bg-[#d9ff38] text-3xl">
          ✓
        </span>
        <h2 className="mt-6 text-5xl font-black leading-none tracking-[-.08em] uppercase">
          You're
          <br />
          on the list.
        </h2>
        <p className="mt-5 max-w-sm text-sm leading-6">
          {message} Look out for a confirmation email with your rider guide.
        </p>
        <a
          className="mt-8 inline-block rounded-full bg-[#071313] px-6 py-3 text-xs font-black text-white"
          href="/"
        >
          Back to the ride
        </a>
      </div>
    </div>
  );
}
