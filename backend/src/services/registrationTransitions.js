const { ConflictError } = require('../errors');
function assertRegistrationTransition(registration, nextStatus) {
  if (nextStatus === registration.status) return;
  if (registration.status === 'checked_in' || registration.checked_in_at) {
    throw new ConflictError('This participant has already checked in. Their entry history must be reviewed before changing registration status.', 'CHECKIN_REVERSAL_REQUIRED');
  }
  if (registration.status === 'cancelled') {
    throw new ConflictError('This registration is cancelled. Reinstatement requires a capacity and payment review.', 'REINSTATEMENT_REQUIRED');
  }
  if (["approved", "checked_in"].includes(nextStatus) && registration.payment_status !== "paid") {
    throw new ConflictError("Payment must be verified before this registration can be approved.", "PAYMENT_REQUIRED");
  }
}
module.exports = { assertRegistrationTransition };
