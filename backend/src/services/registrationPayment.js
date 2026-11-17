const { ConflictError, ValidationError } = require('../errors');
const { activeSeatCounts, effectiveEventCapacity, mergeRaceCategories } = require('./registrationOperations');

function assertPaymentMatches(registration, payment) {
  const amount = Number(payment.amount);
  const paise = Math.round(amount * 100);
  if (!payment.paymentId || payment.paymentId === 'undefined' ||
      !Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 100 - paise) > 0.000001 ||
      paise !== Number(registration.registration_fee_paise) || payment.currency !== 'INR') {
    throw new ValidationError('The payment details do not match this registration. Please contact the event team.', 'PAYMENT_MISMATCH');
  }
}

function paymentNeedsReview(registration, settings, otherRegistrations, now = new Date()) {
  if (registration.status === 'cancelled') return true;
  const counts = activeSeatCounts(otherRegistrations, now);
  const category = mergeRaceCategories(settings.race_categories)[registration.ride_category];
  return !category || counts.occupied >= effectiveEventCapacity(settings) ||
    (counts.byCategory[registration.ride_category]?.occupied || 0) >= Number(category.capacity);
}

function publicPaymentStatus(registration) {
  return { id: registration.id, ride_category: registration.ride_category, status: registration.status,
    payment_status: registration.payment_status, payment_verified_at: registration.payment_verified_at };
}

function assertConfirmedRegistration(registration) {
  if (registration.payment_status !== 'paid' || !['approved', 'checked_in'].includes(registration.status)) {
    throw new ConflictError('Your payment needs review by the event team. Please contact support before making another payment.', 'PAYMENT_REVIEW_REQUIRED');
  }
}
module.exports = { assertPaymentMatches, paymentNeedsReview, publicPaymentStatus, assertConfirmedRegistration };
